/**
 * Rendering stories on a pool of pages (capture.mjs): switching story, resetting, the queue. One
 * entry's capture, once its story is on the page: entry.mjs.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { axeScript } from './page.mjs';
import { navErrorCode, retryOnce } from '../retry.mjs';
import { watchRequests } from '../../dashboard-check/requests.mjs';
import { countingAsked, reactSettings } from '../react/config.mjs';
import { RESET_RENDERS, reactHook } from './react-hook.mjs';
import { reactProbe } from './react-probe.mjs';
import { textSettings } from '../text/config.mjs';
import { captureEntry } from './entry.mjs';
import { contextOf, planGroups, steal } from './plan.mjs';
import { installSeededRandom, RANDOM_SEED } from './seeded-random.mjs';
/** @import { BrowserContext, Page } from 'playwright' */
/** @import { RenderResult } from '../../types.js' */
/** @import { FailedRequest } from '../../dashboard-check/requests.mjs' */
/** @import { BrowserSource, PxsigBrowser, RenderEntry, RenderOptions, RenderOutput, StorybookPreview } from '../../types/t4.js' */
/** @import { PlannedEntry } from './plan.mjs' */

/**
 * Ask the loaded preview to render another story; resolves false if it does not within 10 s.
 * `remount`: a story already shown is torn down and mounted again (Storybook's `forceRemount`), so
 * its components start over (an open menu, a size it measured); module state, storage and args
 * stay on the page.
 * @param {Page} page
 * @param {string} storyId
 * @param {boolean} [remount]
 * @returns {Promise<boolean>}
 */
async function switchStory(page, storyId, remount = false) {
  return page
    .evaluate(
      ({ id, again }) =>
        new Promise((/** @type {(rendered: boolean) => void} */ resolve) => {
          const pv = window.__STORYBOOK_PREVIEW__;
          if (!pv?.channel) return resolve(false);
          const shown = pv.currentRender?.id === id;
          if (shown && !again) return resolve(true);
          // `pv.channel` is checked above; Storybook keeps one channel for the page's life.
          /** @typedef {NonNullable<StorybookPreview['channel']>} Channel */
          const timer = setTimeout(
            () =>
              (/** @type {Channel} */ (pv.channel).off('storyRendered', on), resolve(false)),
            10000
          );
          const on = () => {
            if (pv.currentRender?.id !== id) return;
            clearTimeout(timer);
            /** @type {Channel} */ (pv.channel).off('storyRendered', on);
            resolve(true);
          };
          pv.channel.on('storyRendered', on);
          if (shown) pv.channel.emit('forceRemount', { storyId: id });
          else pv.channel.emit('setCurrentStory', { storyId: id, viewMode: 'story' });
        }),
      { id: storyId, again: remount }
    )
    .catch(() => false);
}

/** @param {Page} page */
async function resetPage(page) {
  await page.mouse.move(0, 0).catch(() => {});
  await page
    .evaluate(() => {
      // A focused element is an HTML, SVG or MathML element: each has `blur`.
      /** @type {HTMLOrSVGElement | null} */ (document.activeElement)?.blur?.();
      window.scrollTo(0, 0);
    })
    .catch(() => {});
}

/**
 * Render manifest entries to `<outDir>/<id>.png` on a pool of pages.
 *
 * An entry is `{ id }` (a plain story, using the run options) or a manifest v2 entry with its own
 * `story`, `globals`, `colorScheme`, `viewport`, `browser`, `ignore`, `interaction`, `delay`,
 * `target`, `play`, `a11y`. Masks, and their record `<id>.masks.json`: masks.mjs.
 * A width suite's entries (`width`, `group`) render on one page per story file, resized to each
 * width and remounted (plan.mjs), story → state → width ascending; a page left with no work takes
 * the back half of the largest such unit another page is on (`steal`).
 * `browser` is a Browser (chromium) or a `browserPool()`.
 *
 * opts: { baseUrl, globals, viewport, colorScheme, settleMs, target, waitFor, concurrency,
 *         css, tokens, a11y, project, renders }
 * `renders` (default: the project's `react.renders`; never when React is off) counts React commits
 * and renders per entry. With `text` on (lib/text/config.mjs), a render also writes its text record,
 * `<id>.boxes.json` (boxes.mjs), unless its entry has `text: false`. `signal` stops the run after
 * the entries started (the others' slots stay empty); `onEntry(done, entry)` follows the run.
 * Returns [{ id, png, ms, error, a11y, renders }] in input order plus wall-clock ms.
 * @param {PxsigBrowser | BrowserSource} browser
 * @param {PlannedEntry[]} stories
 * @param {string} outDir
 * @param {RenderOptions} [opts]
 * @returns {Promise<RenderOutput>}
 */
export async function renderStories(browser, stories, outDir, opts = {}) {
  const {
    baseUrl = 'http://localhost:6006',
    globals = '',
    viewport = [900, 600],
    colorScheme = 'dark',
    settleMs = 200,
    target = '#storybook-root',
    concurrency = 1,
    css = '',
    tokens = null,
    a11y = false,
    project = null,
    fastSwitch = true,
    waitFor = [],
    signal,
    onEntry,
  } = opts;
  // An off switch (`react: false`, --no-react, PXSIG_REACT=off) wins over an explicit `renders`.
  const react = reactSettings(
    /** @type {{ config?: unknown } | null | undefined} */ (project)?.config
  );
  const counting = !react.off && (opts.renders ?? react.renders);
  const asked =
    opts.renders === true ||
    countingAsked(/** @type {{ config?: unknown } | null | undefined} */ (project)?.config);
  const text = textSettings(
    /** @type {{ config?: unknown } | null | undefined} */ (project)?.config
  );
  let reloads = 0;
  // A pool has `get`; a Browser does not.
  const pool =
    typeof (/** @type {Partial<BrowserSource>} */ (browser)?.get) === 'function'
      ? /** @type {BrowserSource} */ (browser)
      : { get: async () => /** @type {PxsigBrowser} */ (browser) };
  mkdirSync(outDir, { recursive: true });
  // One slot per entry, each filled by the worker that renders it.
  /** @type {RenderResult[]} */
  const results = Array.from({ length: stories.length });
  const t0 = performance.now();
  const cfgOf = (/** @type {RenderEntry} */ e) => contextOf(e, { viewport, colorScheme });
  // Work is handed out per (browser context, story file): a worker renders a whole file's
  // stories on one page, switching in place, and reloads between files. Storybook's dev
  // server injects each component's CSS when it is first rendered, so letting a page carry
  // CSS from other files would make equal-specificity rules resolve by visit order. A width
  // suite's context leaves the width out (plan.mjs), so its page is resized to each width.
  const groupKey = (/** @type {RenderEntry} */ e) =>
    `${cfgOf(e).key}|${e.importPath ?? e.story ?? e.id}|${e.globals ?? globals}`;
  const queue = planGroups(stories, groupKey);
  // The units pages are rendering, with the entries each has left.
  /** @type {Set<number[]>} */
  const active = new Set();
  let next = 0;
  let done = 0;
  // Pages capturing at this moment, recorded with each performance record.
  let capturing = 0;
  const axe = a11y && project ? axeScript(project) : '';
  /** @type {import('./entry.mjs').CaptureRun} */
  const run = { target, settleMs, waitFor, css, tokens, counting, asked, text, project, axe };

  async function worker() {
    /** @type {BrowserContext | null} */
    let context = null;
    // Opened before its first use: `ctxKey` starts null, so the first entry opens a context and page.
    let page = /** @type {Page} */ (/** @type {unknown} */ (null));
    /** @type {string | null} */
    let ctxKey = null;
    /** @type {string | null} */
    let loadedGlobals = null;
    // The current entry's failed requests (a story's module that never loaded), said with its error.
    /** @type {FailedRequest[]} */
    const failed = [];
    for (;;) {
      if (signal?.aborted) break;
      // The next unit; once there are none, part of a width unit another page is still on.
      const unit = next < queue.length ? queue[next++] : steal(active, stories);
      if (!unit) break;
      active.add(unit);
      loadedGlobals = null; // a new story file starts on a fresh page load
      while (unit.length) {
        if (signal?.aborted) break;
        // Taken from the front, so a page that steals from this unit takes what is left.
        const i = /** @type {number} */ (unit.shift());
        const e = stories[i];
        const cfg = cfgOf(e);
        const storyId = e.story ?? e.id;
        const png = join(outDir, `${e.id}.png`);
        const t = performance.now();
        try {
          if (ctxKey !== cfg.key) {
            loadedGlobals = null;
            await context?.close();
            const b = await pool.get(cfg.browser);
            context = await b.newContext({
              viewport: { width: cfg.vp[0], height: cfg.vp[1] },
              deviceScaleFactor: 1,
              reducedMotion: 'reduce',
              // `light` or `dark` (schema `$defs/mode`).
              colorScheme: /** @type {'light' | 'dark'} */ (cfg.scheme),
            });
            await context.addInitScript(installSeededRandom, RANDOM_SEED);
            if (counting) {
              await context.addInitScript(reactHook);
              await context.addInitScript(reactProbe);
            }
            page = await context.newPage();
            watchRequests(page, failed);
            ctxKey = cfg.key;
          }
          // Only a width entry's page can be at another size: resize it in place.
          const size = page.viewportSize();
          if (size && (size.width !== cfg.vp[0] || size.height !== cfg.vp[1]))
            await page.setViewportSize({ width: cfg.vp[0], height: cfg.vp[1] });
          failed.length = 0;
          const g = e.globals ?? globals;
          // Switch stories inside the loaded preview (~40 ms) instead of reloading the
          // Storybook bundle (~600 ms). A new page, new globals or a failed switch reloads.
          const canSwitch = fastSwitch && loadedGlobals === g;
          // A switch keeps the page: its render counters start again for this story.
          if (canSwitch && counting) await page.evaluate(RESET_RENDERS).catch(() => {});
          // A width entry never reuses the mount of an earlier width: it remounts its story.
          const switched = canSwitch && (await switchStory(page, storyId, e.width != null));
          if (!switched) {
            const url = `${baseUrl}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story${g ? `&globals=${g}` : ''}`;
            // A connection that broke (lib/retry.mjs NAV_CODES, e.g. Windows' ERR_NO_BUFFER_SPACE) is
            // retried once on a fresh page; an answer (an HTTP error, Storybook's error screen) never.
            const { value: resp } = await retryOnce(
              () => page.goto(url, { waitUntil: 'networkidle', timeout: 30000 }),
              {
                when: (err) => navErrorCode(err) !== null,
                before: async () => {
                  await page.close().catch(() => {});
                  page = await /** @type {BrowserContext} */ (context).newPage();
                  if (e.width != null)
                    await page.setViewportSize({ width: cfg.vp[0], height: cfg.vp[1] });
                  watchRequests(page, failed);
                },
              }
            ).catch((err) => {
              // A page whose navigation failed is left on chrome-error://, and the next entry's
              // navigation on it is interrupted: the next entry starts on a fresh context and page.
              ctxKey = null;
              throw err;
            });
            if (resp && !resp.ok()) throw new Error(`HTTP ${resp.status()}`);
            loadedGlobals = g;
            reloads++;
          }
          capturing++;
          results[i] = await captureEntry(
            page,
            e,
            {
              storyId,
              png,
              browser: cfg.browser,
              fresh: !switched,
              failed,
              t,
              concurrency: capturing,
            },
            run
          ).finally(() => capturing--);
          // Leave nothing behind for the next story on this page: pointer, focus, scroll.
          if (fastSwitch) await resetPage(page);
        } catch (err) {
          results[i] = {
            id: e.id,
            png: null,
            ms: performance.now() - t,
            // Playwright, captureEntry and the throws above reject with an Error.
            error: /** @type {Error} */ (err).message.split('\n')[0],
          };
        }
        onEntry?.(++done, e);
      }
      active.delete(unit);
    }
    await context?.close();
  }

  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  return { results, wallMs: performance.now() - t0, reloads };
}
