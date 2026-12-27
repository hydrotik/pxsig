/** lib/react/summary.mjs — the one line `pxsig react` and `pxsig check` print for a React run. */
/** @import { ReactReport } from '../../types/react.js' */

/**
 * The one-line summary of a run.
 * @param {ReactReport} r
 * @param {number} cached
 */
export function summaryLine(r, cached) {
  const s = r.summary;
  const head = `react: ${s.files} files, ${s.functions} functions`;
  const secs = `${((s.ms ?? 0) / 1000).toFixed(1)} s${cached ? ` (${cached} cached)` : ''}`;
  /** @type {string[]} */
  const parts = [];
  if (!r.base) {
    parts.push(`${s.compiled} compiled`, `${s.bailouts} skipped by the React Compiler`);
    if (s.optedOut) parts.push(`${s.optedOut} opted out`);
  } else {
    parts.push(`${s.newBailouts} newly skipped by the React Compiler`);
    if (s.newFindings) parts.push(`${s.newFindings} new findings`);
    if (s.fixed) parts.push(`${s.fixed} fixed`);
  }
  return [head, ...parts, secs].join(' · ');
}
