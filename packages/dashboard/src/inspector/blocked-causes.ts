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
 * The causes of the entry's block, by code, with the reason the engine gave each. Every blocked
 * check-report row the server or a static report sends carries them: pxsig fills them in for a
 * row from an engine that writes none (lib/mask-words.mjs `rowWithCauses`: the data, with the
 * suites' reports, and a review event's row). None for a row without them.
 */
export const causesOf = (row: Pick<Row, 'masksBlocked'>) => row.masksBlocked?.causes ?? [];
