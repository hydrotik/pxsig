/**
 * One entry's capture on a page that already shows its story (render.mjs loads or switches to it):
 * waiting for the render to settle, the interaction, the screenshot and the records beside it
 * (masks, text, fonts, renders, the React probe's record, a11y).
 */
import { writeFileSync, rmSync } from 'node:fs';
import {
  applyTokenOverrides,
  FREEZE_CSS,
  injectAxe,
  PAUSE_SVG,
  STORYBOOK_ERROR,
  storybookSentinel,
  waitLayoutStable,
  waitMarkupStable,
} from './page.mjs';
import { saidFailed } from '../../dashboard-check/requests.mjs';
import { RESET_RENDERS, STAYED_QUIET, readRenders, rowRenders } from './react-hook.mjs';
import { PROBE_MARK, measuredFields, readProbe, writePerf } from './react-probe.mjs';
import { DRAWN, remountIfDrawn } from './seeded-random.mjs';
import { boxesFile, writeBoxes } from './boxes.mjs';
import { writeFonts } from './fonts.mjs';
import { MASKED, masksFor, writeMasks } from './masks.mjs';
import { lateMasks, measureMasks } from './mask-measure.mjs';
import { overflowMasks } from './mask-overflow.mjs';
import { paintMasks, unmarkMasks, unpaintMasks } from './mask-paint.mjs';
/** @import { Page, PageScreenshotOptions } from 'playwright' */
/** @import { RenderResult } from '../../types.js' */
/** @import { FailedRequest } from '../../dashboard-check/requests.mjs' */
/** @import { RenderEntry, RenderOptions } from '../../types/t4.js' */
/** @typedef {NonNullable<Window['axe']>} Axe */

/**
 * The run's settings every entry's capture reads (renderStories works them out once).
 * @typedef {object} CaptureRun
 * @property {string} target the default element to capture
 * @property {number} settleMs
 * @property {NonNullable<RenderOptions['waitFor']>} waitFor
 * @property {string} css
 * @property {RenderOptions['tokens']} tokens
 * @property {boolean} counting React render counting, and the React probe, are on
 * @property {boolean} [asked] counting was asked for, not only on by default (react/config.mjs
 *   `countingAsked`, or Measure renders): a page with no React still records `renders: null`
 * @property {ReturnType<typeof import('../text/config.mjs').textSettings>} text
 * @property {RenderOptions['project']} project
 * @property {string} axe the axe-core script, or '' when a11y is off
 */

/**
 * Perform an entry's interaction (`hover`, `focus`, `click`, `rightclick`, `press`; names.mjs ACTIONS).
 * @param {Page} page
 * @param {NonNullable<RenderEntry['interaction']>} it
 * @param {string} target
 */
async function interact(page, it, target) {
  const loc = page.locator(it.target ?? `${target} *`).first();
  if (it.action === 'hover') await loc.hover({ timeout: 5000 });
  else if (it.action === 'focus') await loc.focus({ timeout: 5000 });
  else if (it.action === 'click') await loc.click({ timeout: 5000 });
  else if (it.action === 'rightclick') await loc.click({ button: 'right', timeout: 5000 });
  else if (it.action === 'press') {
    if (it.target) await loc.focus({ timeout: 5000 });
    for (const k of /** @type {string[]} */ ([]).concat(it.key ?? 'Tab'))
      await page.keyboard.press(k);
  }
  if (it.waitFor) await page.waitForSelector(it.waitFor, { timeout: 5000 });
  await page.waitForTimeout(it.settleMs ?? 150);
}

/**
 * axe-core over the captured root: its violations, or the first line of the error.
 * @param {Page} page
 * @param {string} axe
 * @param {string} sel
 */
async function runAxe(page, axe, sel) {
  return (
    injectAxe(page, axe)
      .then(() =>
        page.evaluate(
          async ({ sel: root }) => {
            // injectAxe added axe-core to this page just before.
            const r = await /** @type {Axe} */ (window.axe).run(
              document.querySelector(root) ?? document,
              {
                resultTypes: ['violations'],
              }
            );
            return r.violations.map((v) => ({
              id: v.id,
              impact: v.impact,
              help: v.help,
              nodes: v.nodes.length,
              targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
            }));
          },
          { sel }
        )
      )
      .then((violations) => ({ violations }))
      // Playwright rejects with an Error.
      .catch((/** @type {Error} */ err) => ({ error: String(err.message).split('\n')[0] }))
  );
}

/**
 * Capture one entry on `page`, which already shows (or is rendering) `storyId`. Writes `png` and
 * its records; throws on Storybook's error screen or a failed screenshot (the caller records the
 * error). `fresh` is true after a page load (the freeze CSS and token overrides go in once per
 * load); `failed` holds the requests that failed for this entry; `t` is when the entry started.
 * @param {Page} page
 * @param {RenderEntry} e
 * `concurrency` is how many pages were capturing when it started (the performance record's).
 * @param {{ storyId: string, png: string, browser: string, fresh: boolean, failed: FailedRequest[], t: number, concurrency?: number }} at
 * @param {CaptureRun} run
 * @returns {Promise<RenderResult>}
 */
export async function captureEntry(page, e, at, run) {
  const { storyId, png, fresh, failed, t } = at;
  const { target, settleMs, waitFor, css, tokens, counting, text, project, axe } = run;
  // Wait for the story (and its play function) to finish rendering.
  const rendered = () =>
    page
      .waitForFunction(
        (id) =>
          window.__STORYBOOK_PREVIEW__?.currentRender?.id === id &&
          // `phase` may be missing: then it is not one of these.
          /** @type {(string | undefined)[]} */ ([
            'finished',
            'completed',
            'aborted',
            'errored',
          ]).includes(window.__STORYBOOK_PREVIEW__.currentRender.phase),
        storyId,
        { timeout: e.play ? 20000 : 5000 }
      )
      .catch(() => {});
  await rendered();
  // Never record Storybook's own error page as a render (a broken index, an unknown story,
  // a story that threw): that would turn "Unable to index files" into a baseline or a diff.
  const noErrorPage = async () => {
    const sentinel = await page
      .evaluate(storybookSentinel, { id: storyId, root: target })
      .catch(() => null);
    if (sentinel) throw new Error(`${STORYBOOK_ERROR} ${sentinel}${saidFailed(failed)}`);
  };
  await noErrorPage();
  if (fresh) {
    await page.addStyleTag({ content: FREEZE_CSS + css });
    if (tokens) await page.evaluate(applyTokenOverrides, tokens);
  }
  // A load's first render can also load the renderer, which (like the story itself) can draw from
  // Math.random after the story's reseed: render it once more, as a story switched in place renders
  // (seeded-random.mjs). Not a story with a play function, which would run twice. Its render
  // counters start again, as for a switch (lost for the first render if Storybook then does not
  // remount).
  if (fresh && !e.play && (await page.evaluate(DRAWN).catch(() => 0)) > 0) {
    if (counting) await page.evaluate(RESET_RENDERS).catch(() => {});
    if (await page.evaluate(remountIfDrawn, storyId).catch(() => false)) {
      await rendered();
      await noErrorPage();
    }
  }
  await page.evaluate(() => (document.fonts ? document.fonts.ready : null));
  // Capture once the layout stops moving, not after a fixed delay: components that
  // measure themselves (graphs, grids, overflow menus, charts) settle on their own clock.
  // capture.waitFor rules ({ selector, minMs?, stableMarkup? }) add waits for content that
  // animates in JS, each applied when its selector matches.
  const rules = [];
  for (const w of waitFor) if (await page.$(w.selector)) rules.push(w);
  await waitLayoutStable(page, e.target ?? target, {
    minMs: Math.max(settleMs, ...rules.map((w) => w.minMs ?? 0)) + (e.delay ?? 0),
  });
  for (const w of rules) if (w.stableMarkup) await waitMarkupStable(page, w.stableMarkup);
  const mountRead = counting ? await readRenders(page) : undefined;
  // The probe's commits from here on are the interaction's.
  if (counting && e.interaction) await page.evaluate(PROBE_MARK, 'interaction').catch(() => {});
  if (e.interaction) await interact(page, e.interaction, target);
  const renders = counting
    ? e.interaction && mountRead
      ? rowRenders(mountRead, await readRenders(page))
      : rowRenders(mountRead)
    : undefined;
  await page.evaluate(PAUSE_SVG);
  const sel = e.target ?? target;
  const el = await page.$(sel);
  const box = el ? await el.boundingBox() : null;
  // An opened popover/menu portals outside the root: capture the viewport for those states.
  const ofElement = !!el && !!box && box.width > 1 && box.height > 1 && !e.interaction?.fullPage;
  const masks = await measureMasks(page, masksFor(project, e), ofElement ? box : null, sel);
  /** @type {PageScreenshotOptions} */
  const shot = {
    animations: 'disabled',
    timeout: 10000,
    ...(await paintMasks(page, masks.grid)),
  };
  await lateMasks(page, masks);
  // The capture: the probe's commits after it are `after`.
  if (counting) await page.evaluate(PROBE_MARK, 'capture').catch(() => {});
  const buf = await (ofElement ? el.screenshot(shot) : page.screenshot(shot)).finally(() =>
    unpaintMasks(page)
  );
  writeFileSync(png, buf);
  // The text record, read before anything else touches the page; never an earlier render's.
  const boxes = boxesFile(png);
  rmSync(boxes, { force: true });
  const textRes =
    text.on && e.text !== false
      ? await writeBoxes(page, boxes, {
          root: ofElement ? sel : null,
          ignore: [MASKED, ...text.ignore],
        })
      : undefined;
  // After the screenshot and the text record: hiding and showing the values touches neither.
  await overflowMasks(page, masks, () =>
    ofElement
      ? el.screenshot({ animations: 'disabled' })
      : page.screenshot({ animations: 'disabled' })
  );
  writeMasks(png, masks);
  await unmarkMasks(page);
  // The fonts its text was drawn in, after every screenshot (fonts.mjs; Chromium only).
  const fonts = await writeFonts(page, png, {
    root: ofElement ? sel : null,
    browser: at.browser,
  });
  const a11yRes = axe && e.a11y !== false ? await runAxe(page, axe, sel) : null;
  /** @type {RenderResult} */
  const result = {
    id: e.id,
    png,
    ms: performance.now() - t,
    a11y: a11yRes,
    ...(textRes ? { text: textRes } : {}),
    fonts,
  };
  // A commit just before the capture: settled only if React then stayed quiet.
  if (renders && !renders.settled)
    renders.settled = await page.evaluate(STAYED_QUIET).catch(() => false);
  // The probe's record of this same render, written beside the PNG; nothing when it is off.
  const perf = writePerf(png, counting ? await readProbe(page) : undefined, {
    settled: renders?.settled ?? true,
    interaction: !!e.interaction,
    concurrency: at.concurrency ?? 1,
  });
  return Object.assign(result, measuredFields(renders, perf, run.asked === true));
}
