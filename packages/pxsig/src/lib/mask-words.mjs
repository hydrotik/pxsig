/**
 * mask-words.mjs — a row's masks in words, the same everywhere they are said (the check's output,
 * `check --update`, SARIF, the tools): what changed from the baseline's masks, and why no approval
 * passes the entry (crates/pxsig-cli/src/batch/masks.rs and
 * masks/blocked.rs decide both). Selectors and shares only.
 */

/** @import { MasksChanged } from '../types/run.js' */

/** The kinds of mask change, and how each is said. */
const KINDS = /** @type {const} */ ([
  ['added', 'added'],
  ['removed', 'removed'],
  ['grew', 'grew'],
  ['moved', 'moved'],
  ['count', 'changed count'],
]);

/**
 * A mask change with its selectors: `masks changed: 1 added (.a); 2 grew (.b, .c)`.
 * @param {Partial<MasksChanged>} ch
 */
export function maskChange(ch) {
  const parts = KINDS.flatMap(([k, word]) => {
    const s = ch[k] ?? [];
    return s.length ? [`${s.length} ${word} (${s.join(', ')})`] : [];
  });
  return `masks changed: ${parts.join('; ')}`;
}

/**
 * What to do about each cause no approval passes, by its code (`masksBlocked.causes[].code`), in
 * the engine's order (`blocked_causes` and `blocked_fixes` in
 * crates/pxsig-cli/src/batch/masks/blocked.rs say the same).
 */
const FIXES = /** @type {const} */ ({
  container: 'put data-volatile on the element that shows the value (a leaf)',
  reason: 'give data-volatile a reason, e.g. data-volatile="relative time"',
  unmeasured: 'mask at most 500 elements, all there when the story is ready',
  overflow: "let the data-volatile element's box hold all of its content",
  coverage: 'make the masks smaller',
  root: 'mask the value, not the story root',
});

/** The code of each cause no approval passes, in the engine's order (the dashboard's
 * inspector/blocked-causes.ts holds the same list as `CAUSES`; test/dashboard-constants.test.mjs
 * keeps them equal). */
export const blockedCodes = /** @type {(keyof typeof FIXES)[]} */ (Object.keys(FIXES));

/**
 * What to do about one cause no approval passes; null for a code the engine does not write.
 * @param {string} code
 */
export const fixFor = (code) => FIXES[/** @type {keyof typeof FIXES} */ (code)] ?? null;

/**
 * How the engine starts the reason for each cause, by code. A row from an engine that writes no
 * `masksBlocked.causes` (an older one: a stale `PXSIG_BIN`, or a check.json it wrote) has only its
 * `reasons`, and `blockedCauses` tells its causes apart by these.
 */
export const blockedWords = /** @type {const} */ ({
  container: 'mask on a container',
  reason: 'mask needs a reason',
  unmeasured: 'mask not measured',
  overflow: 'mask content outside its box',
  coverage: 'masks cover ',
  root: 'a mask covers the story root',
});

/**
 * The causes no approval passes a row, as the engine wrote them: `masksBlocked.causes`, or for a
 * row without them, each of its `reasons` that starts as one of `blockedWords`. Every reader of a
 * row's causes goes through this.
 * @param {{ masksBlocked?: import('../types/run.js').MasksBlocked, reasons?: string[] }} row
 * @returns {{ code: string, reason: string }[]}
 */
export const blockedCauses = (row) => {
  const b = row.masksBlocked;
  if (!b) return [];
  if (b.causes) return b.causes;
  return (row.reasons ?? []).flatMap((reason) => {
    const code = blockedCodes.find((c) => reason.startsWith(blockedWords[c]));
    return code ? [{ code, reason }] : [];
  });
};

/**
 * Why no approval passes a row: its reasons for `masksBlocked`, as the engine wrote them.
 * @param {{ masksBlocked?: import('../types/run.js').MasksBlocked, reasons?: string[] }} row
 */
export const blockedReasons = (row) => blockedCauses(row).map((c) => c.reason);

/**
 * What to do about a blocked row, each once, in the engine's order (`blocked_fixes`): the
 * `data-volatile` problems, then the share, then the story root.
 * @param {{ masksBlocked?: import('../types/run.js').MasksBlocked, reasons?: string[] }} row
 */
export const blockedFixes = (row) => {
  const codes = new Set(blockedCauses(row).map((c) => c.code));
  return blockedCodes.filter((c) => codes.has(c)).map((c) => FIXES[c]);
};
/** All of an entry's masks together over this share of the capture: a warning. */
export const LARGE_SHARE = 0.25;

/**
 * Why no decision is recorded on a blocked row (the server's refusal of approve, reject and the
 * a11y decisions; `pxsig approve plan`): the masks block it, the author fixes it, and how.
 * @param {{ masksBlocked?: import('../types/run.js').MasksBlocked, reasons?: string[] }} row
 */
export const blockedSay = (row) =>
  `the masks block this entry, and the author fixes it (no decision is needed): ${blockedReasons(row).join('; ')}; ${blockedFixes(row).join('; ')}`;
