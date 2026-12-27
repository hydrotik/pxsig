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
 * Every other decision on a checked entry goes (an accessibility one only where the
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
import { sha256File } from './approvals.mjs';
import { readJson, readJsonKept, readStoreJson, writeJson } from './files.mjs';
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
 * The row a decision recorded (`render`, the row's `renderSha256`, and `baseline`, its
 * `baselineSha256`) is this one.
 * @param {ReviewEntry} d
 * @param {Partial<CheckRow>} row
 */
const madeOn = (d, row) =>
  d.render !== undefined &&
  d.render === row.renderSha256 &&
  (d.baseline ?? null) === (row.baselineSha256 ?? null);

/**
 * A check since the decision keeps it as `keepOnDisk` would (`keepsApproval`): an approval or a
 * review whose bytes (`after`) are the baseline that check compared (`baselineSha256`; a row from
 * before pxsig 0.7.8 has none and is taken to have compared them), and a render that passed against
 * them at the first try. A rejection never. A carried row (`inherited`) is the verdict of the check
 * that made it.
 * @param {ReviewEntry} d
 * @param {Partial<CheckRow>} row
 */
const keptBy = (d, row) =>
  keepsApproval(
    d,
    row.inherited ? { ...row, skipped: false } : row,
    row.baselineSha256 ?? d.after ?? null
  );

/**
 * Whether one check row of the entry leaves a visual decision standing. `keepOnDisk` drops the
 * decisions a check does not keep, but only after the server's check or a `pxsig check` that writes
 * check.json: a report brought in (CI's, copied into the store; after baselines were taken from
 * another branch, say) or `pxsig check --suite <name>` writing check-<name>.json replace the row
 * without it. So every reader of review.json asks this too (`holdsIn`). A row leaves it standing
 * when it is the row the decision recorded (`madeOn`, whatever the clocks say), was checked no
 * later than the decision (`checkedAt`, `at`; a time that does not parse counts as since), or
 * keeps it (`keptBy`). A row with no check time and no render, or no row, leaves it standing; a
 * decision that recorded its row is judged on its own manifest's row by render and baseline,
 * whatever its time (`holdsIn`).
 * @param {ReviewEntry} d the entry's review.json record
 * @param {Partial<CheckRow> | undefined} row a check row of the entry
 */
export function decisionHolds(d, row) {
  if (!row || (!row.checkedAt && !row.renderSha256)) return true;
  const since = !!row.checkedAt && !(Date.parse(row.checkedAt) <= Date.parse(d.at));
  return madeOn(d, row) || !since || keptBy(d, row);
}

/**
 * The store's check reports by suite (null: check.json), each entry id → its row.
 * @typedef {Map<string | null, Map<string | undefined, Partial<CheckRow>>>} Reports
 */

/**
 * Read the store's check reports (`check.json`, every `check-<suite>.json`); `own`, one the reader
 * has parsed already, is used as it is.
 * @param {string} reports the store's reports/
 * @param {{ suite?: string | null, rows?: Iterable<Partial<CheckRow>> | null }} [own]
 * @returns {Reports}
 */
export function readReports(reports, own = {}) {
  /** @type {Reports} */
  const out = new Map();
  const names = existsSync(reports)
    ? readdirSync(reports).filter((n) => n === 'check.json' || /^check-.+\.json$/.test(n))
    : [];
  for (const name of names.sort()) {
    const suite = name === 'check.json' ? null : name.slice('check-'.length, -'.json'.length);
    if (own.rows && suite === (own.suite ?? null)) continue;
    // The check reports are pxsig's own files; one without rows adds none. Kept between reads
    // (`readJsonKept`): every decision and every `/data` answer reads them all.
    const report = /** @type {{ rows?: unknown } | null} */ (
      readJsonKept(join(reports, name), null)
    );
    if (Array.isArray(report?.rows))
      out.set(
        suite,
        new Map(/** @type {Partial<CheckRow>[]} */ (report.rows).map((r) => [r.id, r]))
      );
  }
  if (own.rows) out.set(own.suite ?? null, new Map([...own.rows].map((r) => [r.id, r])));
  return out;
}

/**
 * Whether a decision on file still decides its entry: every report's row of it leaves it standing
 * (`decisionHolds`; one review.json serves a project and its suites, whose reports can each hold a
 * row of the same id, as a mode suite's entry can be the project's too: serve/suites.mjs). A
 * decision that recorded its row (`suite`, the manifest it was made in, null for the project's;
 * `render`, `baseline`) also needs that manifest's row to be the one it was made on, or one that
 * keeps it: a row of another render or baseline there, even one checked before the decision, is
 * not the one it decided.
 * @param {ReviewEntry} d
 * @param {string} id
 * @param {Reports} reports
 */
export function holdsIn(d, id, reports) {
  const own = d.suite !== undefined ? reports.get(d.suite)?.get(id) : undefined;
  if (own && d.render !== undefined && (own.checkedAt || own.renderSha256))
    if (!madeOn(d, own) && !keptBy(d, own)) return false;
  return [...reports.values()].every((m) => decisionHolds(d, m.get(id)));
}

/**
 * The decisions in `review` that still decide their entries (`holdsIn`), as a new object.
 * @template {Record<string, unknown>} R review.json as its reader types it
 * @param {R} review review.json, read
 * @param {Reports} reports the store's check reports (`readReports`)
 * @returns {R}
 */
export function currentReview(review, reports) {
  return /** @type {R} */ (
    Object.fromEntries(
      Object.entries(review ?? {}).filter(
        // review.json is pxsig's own file: entry id → its decision.
        ([id, d]) => !!d && holdsIn(/** @type {ReviewEntry} */ (d), id, reports)
      )
    )
  );
}

/**
 * `<reports>/review.json` (pxsig's own file), less what the store's check reports no longer bear
 * out (`currentReview`).
 * @param {string} reports the store's reports/
 * @param {{ suite?: string | null, rows?: Iterable<Partial<CheckRow>> | null }} [own] a report the
 *   reader has parsed already
 */
export const readCurrentReview = (reports, own) =>
  currentReview(
    /** @type {ReviewFile} */ (readJson(join(reports, 'review.json'), {}) ?? {}),
    readReports(reports, own)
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
 * @returns {string | null} null, or why neither file was touched: one of them cannot be read (it
 *   would be written back without the decisions it held), for the check to say
 */
export function keepOnDisk(at, entries, rows, { manifest = false } = {}) {
  const paths = {
    review: join(at.reports, 'review.json'),
    a11yReview: join(at.reports, 'a11y-review.json'),
  };
  /** @type {{ review: ReviewFile, a11yReview: A11yReviewFile }} */
  let files;
  try {
    // pxsig's own files.
    files = {
      review: /** @type {ReviewFile} */ (readStoreJson(paths.review, {}, at.root)),
      a11yReview: /** @type {A11yReviewFile} */ (readStoreJson(paths.a11yReview, {}, at.root)),
    };
  } catch (e) {
    return `the decisions were not updated after this check: ${/** @type {Error} */ (e).message}`;
  }
  const sig = new Map(entries.map((e) => [e.id, resolve(at.root, e.sig)]));
  if (manifest)
    for (const file of [files.review, files.a11yReview])
      for (const id of Object.keys(file)) if (!sig.has(id)) delete file[id];
  afterCheckDecisions(files, rows, {
    sha: (id) => {
      const path = sig.get(id);
      return path ? sha256File(path) : null;
    },
    accepted: /** @type {A11yBaseline | null} */ (readJson(at.a11y, null)),
  });
  for (const k of /** @type {const} */ (['review', 'a11yReview']))
    if (!manifest || Object.keys(files[k]).length) writeJson(paths[k], files[k], { pretty: true });
    else rmSync(paths[k], { force: true });
  return null;
}
