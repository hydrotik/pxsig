/**
 * The causes masks block an entry with (`masksBlocked.causes`), read the same way for every row
 * (masks.ts). No imports but types, so a test runs it in Node.
 */
import type { Row } from '../data';

/**
 * The code of each cause no approval passes, in the engine's order
 * (crates/pxsig-cli/src/batch/masks/blocked.rs); `inspector.masks.fix.<code>` says what to do
 * about it, the engine's `blocked_fixes` in words.
 */
export const CAUSES = [
  'container',
  'reason',
  'unmeasured',
  'overflow',
  'coverage',
  'root',
] as const;

/**
 * How the engine starts the reason for each cause, by code: a row from an engine that writes no
 * `causes` (an older one, or a check.json it wrote) has only its `reasons`, told apart by these
 * (lib/mask-words.mjs `blockedWords`; test/dashboard-constants.test.mjs keeps them equal).
 */
export const WORDS: Record<(typeof CAUSES)[number], string> = {
  container: 'mask on a container',
  reason: 'mask needs a reason',
  unmeasured: 'mask not measured',
  overflow: 'mask content outside its box',
  coverage: 'masks cover ',
  root: 'a mask covers the story root',
};

/** The causes of the entry's block, as the engine wrote them: `masksBlocked.causes`, or for a
 * row without them, each of its `reasons` that starts as one of `WORDS`. */
export const causesOf = (row: Pick<Row, 'masksBlocked' | 'reasons'>) => {
  const b = row.masksBlocked;
  if (!b) return [];
  if (b.causes) return b.causes;
  return (row.reasons ?? []).flatMap((reason) => {
    const code = CAUSES.find((c) => reason.startsWith(WORDS[c]));
    return code ? [{ code, reason }] : [];
  });
};
