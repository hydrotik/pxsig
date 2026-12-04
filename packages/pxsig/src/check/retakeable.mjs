/**
 * check/retakeable.mjs — of a run's rows, the ones a re-take for a new render environment may write:
 * a render that passes the gate against its baseline, whose baseline's environment differs from
 * this render's (`envMatch` `mismatch` or `unknown`), its masks unchanged. Every other checked row
 * is refused with why. `pxsig check --update --kind environment` (check/update.mjs) and the pxsig
 * repository's own screens (scripts/lib/screens-retake.mjs) both choose through it.
 */
/** @import { CheckRow } from '../types.js' */

/**
 * @param {CheckRow[]} rows
 * @returns {{ take: string[], refused: { id: string, why: string }[] }}
 */
export function retakeable(rows) {
  /** @type {string[]} */
  const take = [];
  /** @type {{ id: string, why: string }[]} */
  const refused = [];
  for (const r of rows) {
    if (r.skipped) continue;
    const why = r.error
      ? 'did not render'
      : r.new
        ? 'new: no baseline to re-take'
        : r.masksChanged || r.masksBlocked
          ? 'its masks changed'
          : !r.pass
            ? 'fails the gate'
            : r.envMatch !== 'mismatch' && r.envMatch !== 'unknown'
              ? null
              : '';
    if (why === '') take.push(r.id);
    else if (why) refused.push({ id: r.id, why });
  }
  return { take, refused };
}
