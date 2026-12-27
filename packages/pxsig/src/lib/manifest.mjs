/**
 * manifest.mjs — manifest v2: every story × its modes × its interaction states.
 *
 * Story-level configuration lives in the CSF file, on a story or its meta:
 *
 *   parameters: {
 *     pxsig: {
 *       disable: true,                          // skip (or tag the story 'no-pxsig')
 *       modes: ['dark', 'light', 'mobile'],     // replace the default mode list
 *       addModes: ['lime'],                     // …or add to it
 *       gate: { threshold: 24, minCells: 3, detail: { minTiles: 4 } },
 *       grid: 96,                               // signature grid for this story
 *       detail: false,                          // no detail channel in its baselines
 *       ignore: ['[data-timestamp]', '.live'],  // masked out before every capture
 *       states: [                               // extra captures after an interaction
 *         { name: 'hover', action: 'hover', target: 'button' },
 *         { name: 'open', action: 'click', target: '[aria-haspopup]', waitFor: '[role="menu"]', fullPage: true },
 *         // actions: hover · focus · click · rightclick · press (key or [keys], on target)
 *         // fullPage: capture the viewport (popups portal outside the story root)
 *       ],
 *       delay: 400,                             // extra settle (ms)
 *       target: '#storybook-root',              // element to capture
 *       a11y: false,                            // skip the axe pass
 *       text: false,                            // record no text (docs/configuration.md#text)
 *       widths: [390, 1280],                    // a width suite's widths for it (false: none)
 *       widthModes: 'all',                      // its width entries' modes: 'default', 'all' or a list
 *     },
 *   }
 *
 * The parameters are read from the running Storybook (one page, the preview's
 * story store), so what the harness, CI and the addon see is exactly what the
 * CSF declares — no parsing of TypeScript.
 *
 * Entry keys: `<storyId>[__<state>][@<mode>]`; the default mode keeps the bare id,
 * so existing baselines keep their names. A width suite's entries are
 * `<storyId>[__<state>]@<mode>-<width>`, the mode always named (lib/entry-id.mjs `widthEntryId`).
 */
// The browser alone, not capture.mjs: its render pipeline is for `check`, not every command.
import { launchBrowser } from './capture/browser.mjs';
import { SetupError } from './workspace.mjs';
import { widthEntryId } from './entry-id.mjs';
import { refuseInvalidNames } from './names.mjs';
import { isWidthList, widthModes, WIDTHS_ARE } from './responsive.mjs';
/** @import { Browser } from 'playwright' */
/** @import { EntryConfig, ManifestEntry, Mode, ManifestSkipped, Project, StoryParameters, StoryPxsigParameters, StorybookPreviewWindow, StoryRef } from '../types.js' */

/**
 * Read parameters.pxsig, tags and play presence for every story id.
 * @param {Project} project
 * @param {string} baseUrl
 * @param {string[]} ids
 * @param {{ browser?: Browser }} [opts]
 * @returns {Promise<Record<string, StoryParameters>>}
 */
export async function harvestParameters(project, baseUrl, ids, { browser: given } = {}) {
  const browser = given ?? (await launchBrowser(project));
  try {
    const page = await browser.newPage();
    await page.goto(`${baseUrl}/iframe.html?id=${encodeURIComponent(ids[0])}&viewMode=story`, {
      waitUntil: 'networkidle',
      timeout: 60000,
    });
    return await page.evaluate(async (/** @type {string[]} */ list) => {
      // Runs in the story page: Storybook's preview is on its window.
      const pv = /** @type {StorybookPreviewWindow} */ (window).__STORYBOOK_PREVIEW__;
      await pv.storeInitializationPromise;
      const store = pv.storyStoreValue;
      /** @type {Record<string, StoryParameters>} */
      const out = {};
      for (let i = 0; i < list.length; i += 32) {
        await Promise.all(
          list.slice(i, i + 32).map(async (id) => {
            try {
              const s = await store.loadStory({ storyId: id });
              // JSON round-trip drops functions; pxsig parameters are plain data.
              out[id] = {
                // The story's own `parameters.pxsig`, in the shape the header above documents.
                pxsig: /** @type {StoryPxsigParameters} */ (
                  JSON.parse(JSON.stringify(s.parameters?.pxsig ?? {}))
                ),
                tags: s.tags ?? [],
                play: !!s.playFunction,
              };
            } catch (e) {
              out[id] = {
                pxsig: {},
                tags: [],
                play: false,
                error: String(/** @type {Error | undefined} */ (e)?.message ?? e),
              };
            }
          })
        );
      }
      return out;
    }, ids);
  } finally {
    if (!given) await browser.close();
  }
}

/**
 * @param {string} id
 * @param {string | null | undefined} state
 * @param {string | null | undefined} mode
 * @param {string | null | undefined} defaultMode
 */
const keyOf = (id, state, mode, defaultMode) =>
  `${id}${state ? `__${state}` : ''}${mode && mode !== defaultMode ? `@${mode}` : ''}`;

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
/** @param {unknown} v */
const isStrings = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
/** @param {unknown} v */
const isPositive = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** Each field expandEntries reads: the check and what the field must be. */
const CHECKS = /** @type {Record<string, [(v: unknown) => boolean, string]>} */ ({
  disable: [(v) => typeof v === 'boolean', 'true or false'],
  modes: [isStrings, 'an array of mode names'],
  addModes: [isStrings, 'an array of mode names'],
  states: [
    (v) =>
      Array.isArray(v) &&
      v.every(
        (/** @type {unknown} */ st) =>
          isObj(st) &&
          typeof st.name === 'string' &&
          (st.action === undefined || typeof st.action === 'string')
      ),
    'an array of { name, action? } objects',
  ],
  viewport: [(v) => Array.isArray(v) && v.length === 2 && v.every(isPositive), '[width, height]'],
  // 0 leaves the adaptive grid on, as it always has.
  grid: [(v) => typeof v === 'number' && Number.isFinite(v) && v >= 0, 'a positive number'],
  gate: [isObj, 'an object'],
  detail: [(v) => typeof v === 'boolean', 'true or false'],
  ignore: [isStrings, 'an array of selectors'],
  delay: [
    (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0,
    'a number of ms, 0 or more',
  ],
  target: [(v) => typeof v === 'string', 'a selector'],
  a11y: [(v) => typeof v === 'boolean', 'true or false'],
  text: [(v) => typeof v === 'boolean', 'true or false'],
  widths: [(v) => v === false || isWidthList(v), `false or ${WIDTHS_ARE}`],
  widthModes: [
    (v) => v === 'default' || v === 'all' || isStrings(v),
    '"default", "all" or an array of mode names',
  ],
});

/**
 * A story's `parameters.pxsig` is user data: a value of the wrong type is a setup error that names
 * the story and the field, like a bad value in pxsig.config.json.
 * @param {string} id
 * @param {unknown} px
 * @returns {StoryPxsigParameters}
 */
function checkParameters(id, px) {
  if (!isObj(px)) throw new SetupError(`story "${id}": parameters.pxsig must be an object`);
  for (const [field, [ok, what]] of Object.entries(CHECKS)) {
    const v = px[field];
    // null is absent, as the fallbacks below read it: a story can cancel an inherited value.
    if (v != null && !ok(v))
      throw new SetupError(`story "${id}": parameters.pxsig.${field} must be ${what}`);
  }
  return px;
}

/**
 * Expand stories into manifest entries.
 * stories: [{ id, importPath, sigFor(key) }]; params: harvestParameters output.
 * Options: `modes` keeps only these modes; `addModes` adds modes to every story
 * (e.g. a cross-browser or mobile matrix run). `widths` makes a width suite's entries instead: each
 * story at each width (its own `widths` replace the list; false or [] skips it), in the default
 * mode, or in `widthModes` (its own `widthModes` replace them), with `width` and `group`, at the
 * story's or mode's height. A story's `parameters.pxsig` field of the wrong type, or a width whose
 * id is a mode's, throws a SetupError naming the story and the field; a state or mode name in an
 * entry id, or an action, not of its form throws one naming each (lib/names.mjs).
 * @param {EntryConfig} config
 * @param {StoryRef[]} stories
 * @param {Record<string, StoryParameters>} params
 * @param {{ modes?: string[], addModes?: string[], widths?: number[], widthModes?: 'default' | 'all' | string[] }} [opts]
 * @returns {{ entries: ManifestEntry[], skipped: ManifestSkipped[], defaultMode: string }}
 */
export function expandEntries(config, stories, params, opts = {}) {
  /** @type {Record<string, Mode>} */
  const modes = config.modes ?? {
    dark: { globals: config.globals ?? '', colorScheme: config.colorScheme ?? 'dark' },
  };
  const defaultMode = config.defaultMode ?? Object.keys(modes)[0];
  const byDefault = config.modesByDefault ?? [defaultMode];
  /** @type {ManifestEntry[]} */
  const entries = [];
  /** @type {ManifestSkipped[]} */
  const skipped = [];
  for (const s of stories) {
    /** @type {StoryParameters} */
    const p = params[s.id] ?? { pxsig: {}, tags: [] };
    const px = checkParameters(s.id, p.pxsig ?? {});
    if (px.disable || p.tags?.includes('no-pxsig')) {
      skipped.push({
        id: s.id,
        reason: px.disable ? 'parameters.pxsig.disable' : "tag 'no-pxsig'",
      });
      continue;
    }
    // A width suite: the story's widths, else the suite's; none (false or []) leaves it out.
    const widths = opts.widths ? (px.widths === false ? [] : (px.widths ?? opts.widths)) : [null];
    if (!widths.length) {
      if (px.widths != null) skipped.push({ id: s.id, reason: 'parameters.pxsig.widths' });
      continue;
    }
    let list = opts.widths
      ? widthModes(px.widthModes ?? opts.widthModes, modes, defaultMode)
      : Array.isArray(px.modes)
        ? px.modes
        : [...byDefault, ...(px.addModes ?? []), ...(opts.addModes ?? [])];
    list = [...new Set(list)].filter((m) => modes[m]);
    // `opts.modes` was checked just before.
    if (opts.modes && !opts.widths)
      list = list.filter((m) => /** @type {string[]} */ (opts.modes).includes(m));
    const states = [null, ...(Array.isArray(px.states) ? px.states : [])];
    for (const mode of list) {
      const md = modes[mode];
      const size = px.viewport ?? md.viewport ?? config.viewport ?? [900, 600];
      for (const w of widths)
        if (w != null && modes[`${mode}-${w}`])
          throw new SetupError(
            `story "${s.id}": width ${w} in mode "${mode}" makes the entry id of mode "${mode}-${w}" (@${mode}-${w}): rename that mode`
          );
      for (const st of states)
        for (const w of widths) {
          const { id: key, group } =
            w == null
              ? { id: keyOf(s.id, st?.name, mode, defaultMode), group: null }
              : widthEntryId(s.id, st?.name, mode, w);
          entries.push({
            id: key,
            story: s.id,
            mode,
            state: st?.name ?? null,
            sig: s.sigFor(key),
            importPath: s.importPath,
            globals: md.globals ?? config.globals ?? '',
            colorScheme: md.colorScheme ?? config.colorScheme ?? 'dark',
            // A width replaces the width only: the height stays the story's, the mode's or the project's.
            viewport: w == null ? size : [w, size[1]],
            browser: md.browser ?? 'chromium',
            ...(px.grid ? { grid: px.grid } : {}),
            ...(px.gate ? { gate: px.gate } : {}),
            ...(px.detail === false ? { detail: false } : {}),
            ...(px.ignore?.length ? { ignore: px.ignore } : {}),
            ...(st ? { interaction: st } : {}),
            ...(px.delay ? { delay: px.delay } : {}),
            ...(px.target ? { target: px.target } : {}),
            ...(p.play ? { play: true } : {}),
            a11y: px.a11y !== false && config.a11y !== false,
            ...(px.text === false ? { text: /** @type {const} */ (false) } : {}),
            ...(w == null ? {} : { width: w, group: /** @type {string} */ (group) }),
          });
        }
    }
  }
  refuseInvalidNames({ entries, defaultMode });
  return { entries, skipped, defaultMode };
}
