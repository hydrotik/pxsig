/**
 * lib/kept-a11y.mjs — whether an accessibility decision on file (reports/a11y-review.json) still
 * decides its entry, as lib/kept-decisions.mjs `holdsIn` asks of a visual one. `keepOnDisk` drops
 * the decisions a check does not keep (`keepsAccept`), but only after the server's check or a
 * `pxsig check` that writes check.json: a report brought in (CI's, copied into the store) or
 * `pxsig check --suite <name>` without `--out check`, which writes check-<name>.json, replace the
 * row without it. So every reader of a11y-review.json asks this too.
 */
import { join } from 'node:path';
import { readJson } from './files.mjs';
import { keepsAccept, readReports } from './kept-decisions.mjs';
/** @import { CheckRow } from '../types.js' */
/** @import { A11yBaseline, A11yReviewEntry, A11yReviewFile } from '../types/t5.js' */
/** @import { Reports } from './kept-decisions.mjs' */

/**
 * A row that checked accessibility: it has axe results, or an error (render or engine;
 * `afterCheckDecisions`).
 * A row without (`--no-a11y`, a skipped entry) leaves the decision, as on disk.
 * @param {Partial<CheckRow>} row
 */
const a11yChecked = (row) => !!row.error || Array.isArray(row.a11y?.violations);

/**
 * The rule ids of a row's axe violations, sorted (null: no axe results): what a decision recorded
 * as `found`.
 * @param {Partial<CheckRow> | undefined} row
 * @returns {string[] | null}
 */
export const foundIn = (row) =>
  Array.isArray(row?.a11y?.violations) ? row.a11y.violations.map((v) => v.id).sort() : null;

/** @param {string[] | null | undefined} a @param {string[] | null | undefined} b */
const same = (a, b) =>
  Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * The row a decision recorded is this one: a row with a verdict (no error; not skipped, unless
 * carried: `inherited`), of the same render (`render`, the row's `renderSha256`) and the same
 * violations (`found`, their rule ids). Pixels alone do not decide axe's results, so a decision
 * recorded without `found` never matches. An accept also needs a11y.json to hold the list it wrote
 * (`after`), as `keepsAccept` does. A decision on its own row stands whatever the clocks say, a
 * rejection too (as a visual one, lib/kept-decisions.mjs); a check by the server, or a
 * `pxsig check` that writes check.json, still clears a rejection (`keepOnDisk`).
 * @param {A11yReviewEntry} d
 * @param {Partial<CheckRow>} row
 * @param {string[] | null | undefined} accepted the entry's accepted list in a11y.json now
 */
const madeOn = (d, row, accepted) =>
  !row.error &&
  (!row.skipped || !!row.inherited) &&
  d.render !== undefined &&
  d.render === row.renderSha256 &&
  same(d.found, foundIn(row)) &&
  (d.state !== 'accepted' || same(d.after, accepted));

/**
 * A check since the decision that keeps it, as `keepOnDisk` would (`keepsAccept`): an accept while
 * a11y.json holds the list it wrote and no violation is off it. A rejection never. A carried row
 * (`inherited`) is the verdict of the check that made it.
 * @param {A11yReviewEntry} d
 * @param {Partial<CheckRow>} row
 * @param {string[] | null | undefined} accepted the entry's accepted list in a11y.json now
 */
const keptBy = (d, row, accepted) =>
  keepsAccept(d, row.inherited ? { ...row, skipped: false } : row, accepted);

/**
 * Whether one check row of the entry leaves an accessibility decision standing: no row; a row that
 * did not check accessibility, or has no check time and no render; the row the decision recorded
 * (`madeOn`: same render and violations, whatever the clocks say); one checked no later than the
 * decision (`checkedAt`, `at`; a time that does not parse counts as since); or one that keeps it
 * (`keptBy`).
 * @param {A11yReviewEntry} d the entry's a11y-review.json record
 * @param {Partial<CheckRow> | undefined} row a check row of the entry
 * @param {string[] | null | undefined} accepted the entry's accepted list in a11y.json now
 */
export function a11yDecisionHolds(d, row, accepted) {
  if (!row || !a11yChecked(row) || (!row.checkedAt && !row.renderSha256)) return true;
  const since = !!row.checkedAt && !(Date.parse(row.checkedAt) <= Date.parse(d.at));
  return madeOn(d, row, accepted) || !since || keptBy(d, row, accepted);
}

/**
 * Whether an accessibility decision on file still decides its entry: every report's row of it
 * leaves it standing (`a11yDecisionHolds`). One that recorded its row (`suite`, `render`, `found`)
 * also needs its own manifest's row, where that row checked accessibility, to be that row or one
 * that keeps it, whatever the clocks say.
 * @param {A11yReviewEntry} d
 * @param {string} id
 * @param {Reports} reports the store's check reports (`readReports`)
 * @param {A11yBaseline | null | undefined} base a11y.json, read
 */
export function a11yHoldsIn(d, id, reports, base) {
  const accepted = base?.[id];
  const own = d.suite !== undefined ? reports.get(d.suite)?.get(id) : undefined;
  if (own && d.render !== undefined && a11yChecked(own) && (own.checkedAt || own.renderSha256))
    if (!madeOn(d, own, accepted) && !keptBy(d, own, accepted)) return false;
  return [...reports.values()].every((m) => a11yDecisionHolds(d, m.get(id), accepted));
}

/**
 * The decisions in `a11yReview` that still decide their entries (`a11yHoldsIn`), as a new object.
 * @template {Record<string, unknown>} R a11y-review.json as its reader types it
 * @param {R} a11yReview a11y-review.json, read
 * @param {Reports} reports
 * @param {A11yBaseline | null | undefined} base a11y.json, read
 * @returns {R}
 */
export function currentA11yReview(a11yReview, reports, base) {
  return /** @type {R} */ (
    Object.fromEntries(
      Object.entries(a11yReview ?? {}).filter(
        // a11y-review.json is pxsig's own file: entry id → its decision.
        ([id, d]) => !!d && a11yHoldsIn(/** @type {A11yReviewEntry} */ (d), id, reports, base)
      )
    )
  );
}

/**
 * `<reports>/a11y-review.json` (pxsig's own file), less what the store's check reports no longer
 * bear out (`currentA11yReview`).
 * @param {string} reports the store's reports/
 * @param {string} a11y the store's a11y.json
 * @param {{ suite?: string | null, rows?: Iterable<Partial<CheckRow>> | null }} [own] a report the
 *   reader has parsed already
 */
export const readCurrentA11yReview = (reports, a11y, own) =>
  currentA11yReview(
    /** @type {A11yReviewFile} */ (readJson(join(reports, 'a11y-review.json'), {}) ?? {}),
    readReports(reports, own),
    /** @type {A11yBaseline | null} */ (readJson(a11y, null))
  );
