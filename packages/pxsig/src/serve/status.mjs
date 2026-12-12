/**
 * serve/status.mjs — one entry's state for `GET /__pxsig/status` (the Storybook addon's sidebar),
 * and the rank that makes a story's status its worst entry's, whatever the order.
 *
 * A review decision wins, except Mark reviewed's, which reads as the check. An entry with no baseline yet is `new`. An entry check/report.mjs
 * carried forward reads `skipped` unless review.json holds a decision on it (the check keeps
 * those: lib/kept-decisions.mjs `keepOnDisk`), so a story whose entries were all carried, none
 * decided, reads `skipped`, not `pass`.
 */
import { drifts } from '../lib/drift.mjs';
/** @import { CheckRow } from '../types.js' */

/** @type {Record<string, number>} */
const RANK = {
  error: 8,
  rejected: 7,
  changed: 6,
  new: 5,
  flaky: 4,
  drift: 3,
  approved: 2,
  pass: 1,
  skipped: 0,
};

/**
 * Whether `state` outranks a story's status so far (`''`: no entry yet, so any state does).
 * @param {string} state
 * @param {string} status
 */
export const outranks = (state, status) => (RANK[state] ?? 0) > (RANK[status] ?? -1);

/**
 * One entry's state, and whether masks no approval passes block it: the addon shows an error
 * while the state stays a verdict. Only a compared entry carries `masksBlocked` (a new one fails
 * before its masks are read). A blocked entry is `changed`, which outranks `new`: a blocked story
 * is never `new`.
 * @param {Partial<CheckRow>} r the entry's check row
 * @param {string | undefined} decision its review.json state, if any
 * @returns {{ state: string, blocked: boolean }}
 */
export function entryStatus(r, decision) {
  const verdict = r.skipped
    ? 'skipped'
    : r.error
      ? 'error'
      : r.flaky
        ? 'flaky'
        : r.pass
          ? drifts(r)
            ? 'drift'
            : 'pass'
          : r.new
            ? 'new'
            : 'changed';
  // Mark reviewed is no verdict the addon knows: the entry reads as its check, as in the dashboard.
  // A check keeps a review only on a pass, so a carried reviewed entry reads `pass`.
  const state =
    decision === 'reviewed' ? (verdict === 'skipped' ? 'pass' : verdict) : (decision ?? verdict);
  return { state, blocked: state === 'changed' && !!r.masksBlocked };
}
