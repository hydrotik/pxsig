/**
 * lib/kept-decisions.mjs — what a check keeps of the decisions on the entries it checked
 * (reports/review.json, reports/a11y-review.json). A fresh verdict replaces a decision on the old
 * one, except a person's approval, review or accept whose bytes are unchanged:
 *
 * - an approval, or a review ("Mark reviewed", which wrote none: its `after` is the bytes it
 *   vouched for), stays while the entry's baseline file still holds the bytes the approval wrote (the
 *   record's `after`, their sha256) and the new render passes against them at the first try (a
 *   flaky row, which passed on a retry, drops it). A drifting row passes, so it keeps it; so does
 *   another decision that wrote the same bytes again;
 * - an accept stays while the entry's accepted list in a11y.json is still the one the accept wrote
 *   (the record's `after`) and the new render has no violation off that list. A render without axe
 *   results (`--no-a11y`) did not check accessibility and leaves it; a render error drops it.
 *
 * Every other decision on a checked entry goes, as before (an accessibility one only where the
 * check has axe results or an error): a rejection (its open rejection, with the reasons, stays in
 * reports/rejections.json), an approval or accept without `after`, and an approval that wrote an
 * accessibility list but recorded no `a11yAfter` (pxsig 0.7.7's).
 * Approvals, reviews and accepts are a person's only (lib/guard.mjs: the MCP's token may reject,
 * never approve, mark reviewed or accept). A check needs no token (the MCP's pxsig_check, a project's Storybook page):
 * clearing a person's approval there would let an assistant's reject take its place
 * (serve/review.mjs `agentMayClear` reads the record) and drop the approval's one-click undo.
 */
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sha256 } from './approvals.mjs';
import { readJson, writeJson } from './files.mjs';
/** @import { CheckRow } from '../types.js' */
/** @import { A11yBaseline } from '../types/t5.js' */
/** @import { A11yReviewEntry, A11yReviewFile, ReviewEntry, ReviewFile } from '../types/t5.js' */

/**
 * An undo's notice when the accepted list it would restore changed since its decision.
 * @param {string} id
 */
export const LIST_LEFT = (id) =>
  `${id}: the accepted list changed after that decision (an accept, an unaccept or a prune); the undo left it as it is`;

/**
 * A render that has a verdict: rendered, not skipped, no error.
 * @param {Partial<CheckRow> | undefined} row
 * @returns {row is Partial<CheckRow>}
 */
const checked = (row) => !!row && !row.skipped && !row.error;

/**
 * Whether a check keeps a person's approval or review: the baseline still holds the approved (or
 * reviewed) bytes, and the new render passes against them at the first try.
 * @param {ReviewEntry | undefined} d the entry's review.json record
 * @param {Partial<CheckRow> | undefined} row the check's new row
 * @param {string | null} sha the sha256 of the entry's baseline file now (null: no file)
 */
export const keepsApproval = (d, row, sha) =>
  (d?.state === 'approved' || d?.state === 'reviewed') &&
  typeof d.after === 'string' &&
  d.after === sha &&
  // One that wrote an accessibility list has kept it since `a11yAfter`, without which its undo
  // could not tell an accept made since (serve/review.mjs `unapprove`): such a record goes.
  (!('a11yBefore' in d) || Array.isArray(d.a11yAfter)) &&
  checked(row) &&
  row.pass === true &&
  !row.flaky;

/**
 * Whether a visual decision on file still decides its entry, as the entry's check row now stands.
 * `keepOnDisk` drops the decisions a check does not keep, but only after a check run here: a
 * report brought in (CI's, copied into the store) or baselines taken from another branch replace
 * the row without it. So every reader of review.json asks this too (`currentReview`):
 *
 * - on the row the decision was made on, it holds: the row was checked no later than the decision
 *   (its `checkedAt`, `at`) and, when the decision recorded the render it was made on (`render`;
 *   older records have none), that render is still the row's (`renderSha256`);
 * - on a row checked since, it holds only as a check here would keep it (`keepsApproval`): an
 *   approval or a review whose bytes (`after`) are the baseline that check compared
 *   (`baselineSha256`), and a render that passed against them at the first try. A rejection never.
 *
 * A row carried forward (`inherited`) keeps its verdict and its time. A row with no check time
 * (`checkedAt`), or no row, cannot say: the decision holds, as before.
 * @param {ReviewEntry} d the entry's review.json record
 * @param {Partial<CheckRow> | undefined} row the entry's row in the check report on file
 */
export function decisionHolds(d, row) {
  if (!row?.checkedAt) return true;
  const since = Date.parse(row.checkedAt) > Date.parse(d.at);
  const sameRender = !d.render || !row.renderSha256 || d.render === row.renderSha256;
  if (!since && sameRender) return true;
  // A carried row is the verdict of the check that made it.
  const verdict = row.inherited ? { ...row, skipped: false } : row;
  return keepsApproval(d, verdict, row.baselineSha256 ?? null);
}

/**
 * The decisions in `review` that still decide their entries (`decisionHolds`), as a new object.
 * @template {Record<string, unknown>} R review.json as its reader types it
 * @param {R} review review.json, read
 * @param {Iterable<Partial<CheckRow>> | null | undefined} rows the check report's rows
 * @returns {R}
 */
export function currentReview(review, rows) {
  const byId = new Map([...(rows ?? [])].map((r) => [r.id, r]));
  return /** @type {R} */ (
    Object.fromEntries(
      Object.entries(review ?? {}).filter(
        // review.json is pxsig's own file: entry id → its decision.
        ([id, d]) => !!d && decisionHolds(/** @type {ReviewEntry} */ (d), byId.get(id))
      )
    )
  );
}

/**
 * The rows a reader judges review.json by: its own report's (check.json, or the suite's it reads),
 * then, for an entry it has no row of, the newest of the store's other reports (check.json and every
 * `check-<suite>.json`). One review.json serves the project and its suites, and a width suite's
 * entries are in its own report only: without its row, a decision on one would hold whatever that
 * suite's check said since.
 * @param {string} reports the store's reports/
 * @param {Iterable<Partial<CheckRow>> | null | undefined} rows the reader's own report's rows
 * @returns {Partial<CheckRow>[]}
 */
export function withSuiteRows(reports, rows) {
  /** @type {Map<string | undefined, Partial<CheckRow>>} */
  const own = new Map([...(rows ?? [])].map((r) => [r.id, r]));
  /** @type {Map<string | undefined, Partial<CheckRow>>} */
  const other = new Map();
  const names = existsSync(reports)
    ? readdirSync(reports).filter((n) => n === 'check.json' || /^check-.+\.json$/.test(n))
    : [];
  for (const name of names.sort()) {
    // The check reports are pxsig's own files; one without rows adds none.
    const report = /** @type {{ rows?: unknown } | null} */ (readJson(join(reports, name), null));
    if (!Array.isArray(report?.rows)) continue;
    for (const r of /** @type {Partial<CheckRow>[]} */ (report.rows)) {
      if (own.has(r.id)) continue;
      const was = other.get(r.id);
      if (!was || Date.parse(r.checkedAt ?? '') > Date.parse(was.checkedAt ?? ''))
        other.set(r.id, r);
    }
  }
  return [...own.values(), ...other.values()];
}

/**
 * `<reports>/review.json` (pxsig's own file), less what the rows no longer bear out
 * (`currentReview`): `rows`, then the store's other reports' (`withSuiteRows`).
 * @param {string} reports the store's reports/
 * @param {Iterable<Partial<CheckRow>> | null | undefined} rows the reader's own report's rows
 */
export const readCurrentReview = (reports, rows) =>
  currentReview(
    /** @type {ReviewFile} */ (readJson(join(reports, 'review.json'), {}) ?? {}),
    withSuiteRows(reports, rows)
  );

/**
 * Whether a check keeps a person's accept: a11y.json still holds the list the accept wrote, and
 * every violation of the new render is on it.
 * @param {A11yReviewEntry | undefined} d the entry's a11y-review.json record
 * @param {Partial<CheckRow> | undefined} row the check's new row
 * @param {string[] | null | undefined} accepted the entry's accepted rule ids in a11y.json now
 */
export function keepsAccept(d, row, accepted) {
  if (d?.state !== 'accepted' || !Array.isArray(d.after) || !Array.isArray(accepted)) return false;
  if (d.after.length !== accepted.length || d.after.some((r, i) => r !== accepted[i])) return false;
  const found = checked(row) ? row.a11y?.violations : null;
  return Array.isArray(found) && found.every((v) => accepted.includes(v.id));
}

/**
 * Drop, in place, the decisions a check does not keep on the entries it checked.
 * @param {{ review: ReviewFile, a11yReview: A11yReviewFile }} files the two review files, read
 * @param {Iterable<[string, Partial<CheckRow> | undefined]>} rows entry id → its new row, for the
 *   entries this check rendered
 * @param {{ sha: (id: string) => string | null, accepted: Record<string, string[]> | null }} now
 *   the entry's baseline sha256 (asked only for an approval), and a11y.json as it is
 * @returns {boolean} whether either file changed
 */
export function afterCheckDecisions({ review, a11yReview }, rows, now) {
  let changed = false;
  for (const [id, row] of rows) {
    if (review[id] && !keepsApproval(review[id], row, review[id].after ? now.sha(id) : null)) {
      delete review[id];
      changed = true;
    }
    // A row without axe results (`--no-a11y`, a skipped entry) did not check accessibility: its
    // decision stays, as on an entry the check did not render. A render error drops it.
    const a11yChecked = !!row?.error || Array.isArray(row?.a11y?.violations);
    if (a11yReview[id] && a11yChecked && !keepsAccept(a11yReview[id], row, now.accepted?.[id])) {
      delete a11yReview[id];
      changed = true;
    }
  }
  return changed;
}

/**
 * The review files on disk after a check (the server's, within its decisions' chain, and
 * `pxsig check`'s): the decisions it keeps on the entries it rendered (`rows`), every decision on
 * an entry it did not. With `manifest`, `entries` is the whole manifest: a decision on an entry gone
 * from it goes, and a file left with none is removed (`pxsig check` deleted both files before).
 * @param {{ reports: string, a11y: string, root: string }} at the store's reports/, its a11y.json
 *   and the workspace root (an entry's `sig` is relative to it)
 * @param {{ id: string, sig: string }[]} entries the entries the check knows, with their baselines
 * @param {Iterable<[string, Partial<CheckRow> | undefined]>} rows entry id → its new row
 * @param {{ manifest?: boolean }} [opts]
 */
export function keepOnDisk(at, entries, rows, { manifest = false } = {}) {
  const paths = {
    review: join(at.reports, 'review.json'),
    a11yReview: join(at.reports, 'a11y-review.json'),
  };
  // pxsig's own files.
  const files = {
    review: /** @type {ReviewFile} */ (readJson(paths.review, {}) ?? {}),
    a11yReview: /** @type {A11yReviewFile} */ (readJson(paths.a11yReview, {}) ?? {}),
  };
  const sig = new Map(entries.map((e) => [e.id, resolve(at.root, e.sig)]));
  if (manifest)
    for (const file of [files.review, files.a11yReview])
      for (const id of Object.keys(file)) if (!sig.has(id)) delete file[id];
  afterCheckDecisions(files, rows, {
    sha: (id) => {
      const path = sig.get(id);
      return path ? sha256(path) : null;
    },
    accepted: /** @type {A11yBaseline | null} */ (readJson(at.a11y, null)),
  });
  for (const k of /** @type {const} */ (['review', 'a11yReview']))
    if (!manifest || Object.keys(files[k]).length) writeJson(paths[k], files[k], { pretty: true });
    else rmSync(paths[k], { force: true });
}
