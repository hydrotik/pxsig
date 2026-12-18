/**
 * How renderStories (render.mjs) hands out its entries: which browser context an entry needs, and
 * which entries one page renders in a row. A width suite's entries (manifest `width`) share a
 * context across widths, so one page renders a story file's entries at every width, resizing in
 * place instead of opening a context per width.
 */
/** @import { RenderEntry } from '../../types/t4.js' */

/**
 * An entry to render; a width suite's entry also has the manifest's `width` (the width it is
 * captured at) and `group` (its id without the width).
 * @typedef {RenderEntry & { width?: number, group?: string }} PlannedEntry
 */

/**
 * The browser context an entry renders in: its browser, viewport and colour scheme. `key` is the
 * same for entries that can share a context. A width entry's key leaves its width out
 * (`browser|scheme|height`), since the page is resized to each width; any other entry's key is
 * `browser|<width>x<height>|scheme`, as before widths.
 * @param {PlannedEntry} e
 * @param {{ viewport: [number, number], colorScheme: string }} run the run's defaults
 */
export function contextOf(e, run) {
  const vp = e.viewport ?? run.viewport;
  const browser = e.browser ?? 'chromium';
  const scheme = e.colorScheme ?? run.colorScheme;
  return {
    browser,
    vp,
    scheme,
    key: e.width == null ? `${browser}|${vp.join('x')}|${scheme}` : `${browser}|${scheme}|${vp[1]}`,
  };
}

/**
 * The run's work: entries grouped by `groupKey` (a context and a story file), the groups in key
 * order, each group's entries in input order, except that a width group's entries (manifest
 * `group`) sit together, at the place of the group's first entry, in ascending width. So a page
 * renders story → state → width ascending. Returns each group's entry indices.
 * @param {PlannedEntry[]} entries
 * @param {(e: PlannedEntry) => string} groupKey
 * @returns {number[][]}
 */
export function planGroups(entries, groupKey) {
  /** @type {Map<string, number[]>} */
  const groups = new Map();
  entries.forEach((e, i) => {
    const k = groupKey(e);
    if (!groups.has(k)) groups.set(k, []);
    // Set on the line above when it was missing.
    /** @type {number[]} */ (groups.get(k)).push(i);
  });
  for (const idx of groups.values()) {
    /** @type {Map<string, number>} */
    const first = new Map();
    for (const i of idx) {
      const g = entries[i].group;
      if (g != null && !first.has(g)) first.set(g, i);
    }
    const rank = (/** @type {number} */ i) => {
      const g = entries[i].group;
      return g == null ? i : /** @type {number} */ (first.get(g));
    };
    idx.sort(
      (a, b) => rank(a) - rank(b) || (entries[a].width ?? 0) - (entries[b].width ?? 0) || a - b
    );
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, idx]) => idx);
}

/**
 * Work for a page that has run out: the back half of the largest width unit (a story file's width
 * entries, planGroups) that another page has not finished, or null when none has 2 entries left.
 * The unit keeps its front half; the page that steals loads the story afresh. So one page per
 * story file never leaves pages idle when a run has fewer story files than pages. Units without
 * widths are never split: those runs render as before widths.
 * @param {Iterable<number[]>} active each unfinished unit's entries not yet started
 * @param {PlannedEntry[]} entries
 * @returns {number[] | null}
 */
export function steal(active, entries) {
  /** @type {number[] | null} */
  let from = null;
  for (const u of active)
    if (u.length >= 2 && entries[u[0]].width != null && (!from || u.length > from.length)) from = u;
  return from ? from.splice(Math.ceil(from.length / 2)) : null;
}
