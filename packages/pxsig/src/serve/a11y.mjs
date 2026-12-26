/**
 * serve/a11y.mjs — accessibility decisions through the server: accept, reject, unaccept and
 * unreview an entry's axe violations, and `pxsig a11y --prune` for the store the server holds.
 */
import { dirname, join } from 'node:path';
import { decisionRef, newBatch, ownBatch, stamp } from '../lib/approvals.mjs';
import { appendLine, readJson, readStoreJson, writeJson } from '../lib/files.mjs';
import { keepReason, reportsIgnoredAsync, reportsStateAsync } from '../lib/decisions.mjs';
import { applyPrune } from '../lib/prune.mjs';
import { httpError } from './http.mjs';
import { needLock } from './projects.mjs';
import { checkPatch, updateCheckRows } from './report-rows.mjs';
import {
  agentMayClearRejection,
  closeAfter,
  hasNote,
  refuseUnreadableRejections,
  rejectWithNote,
} from './rejections.mjs';
import { agentMayClear, refuseBlocked, refuseChecking } from './review.mjs';
import { scheduleIntegrity } from './integrity.mjs';
import { serialise } from './serialise.mjs';
import { refuseOtherRender, suiteTag } from './suites.mjs';
import { LIST_LEFT, readReports } from '../lib/kept-decisions.mjs';
import { a11yHoldsIn, foundIn } from '../lib/kept-a11y.mjs';
/** @import { Project } from '../types.js' */
/**
 * @import { A11yBaseline, A11yReviewFile, CheckReport, DecisionMeta, RequestBody } from '../types/t5.js'
 */
/** @import { ServeContext } from '../types/serve.js' */
/** @import { ProjectState } from './projects.mjs' */
/** @import { Written } from './report-rows.mjs' */

// Separate from the visual verdict: accepting puts an entry's current axe violations on its
// accepted list (<store>/a11y.json); rejecting marks them for a fix, with an optional reason that
// stays open past the check (serve/rejections.mjs). A check of the entry drops a rejection, and an
// accept once a11y.json or the render's violations moved off it (lib/kept-decisions.mjs); a report
// brought in, or one `pxsig check --suite` writes, ends them for every reader too
// (lib/kept-a11y.mjs). Every
// accept and undo is logged beside a11y.json, with the decision's opaque reference; an accept's
// reason stays in the git-ignored reports/ (lib/decisions.mjs), never on the line.

/**
 * @param {Project} P
 * @param {Record<string, unknown> & { via: string }} line
 */
export const a11yLog = (P, line) =>
  appendLine(join(dirname(P.store.a11y), 'a11y-decisions.ndjson'), stamp(line));
/**
 * @param {Project} P
 * @param {A11yBaseline} base
 */
export const writeA11y = (P, base) => writeJson(P.store.a11y, base, { pretty: true });

/**
 * The entry's check row counted against the accepted list `list`: its new violations are the ones
 * off it.
 * @param {ProjectState} S
 * @param {string} id
 * @param {string[]} list
 */
const rowAccepted = (S, id, list) =>
  updateCheckRows(S, (r) =>
    r.id === id && r.a11y?.violations
      ? {
          ...r,
          a11y: {
            ...r.a11y,
            baseline: list,
            new: r.a11y.violations.filter((v) => !list.includes(v.id)).length,
          },
        }
      : null
  );

/**
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {string} action `a11y-accept`, `a11y-reject`, `a11y-unaccept` or `a11y-unreview`
 * @param {string} id
 * @param {DecisionMeta} [meta]
 */
export const a11yReview = (srv, S, action, id, meta = {}) =>
  serialise(S.reviewPath, () => a11yDecide(srv, S, action, id, meta));

/**
 * One accessibility decision, after the project's earlier ones (serve/serialise.mjs).
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {string} action
 * @param {string} id
 * @param {DecisionMeta} meta
 */
async function a11yDecide(srv, S, action, id, meta) {
  needLock(srv, S);
  const { P, manifest } = S;
  if (!manifest.stories.some((e) => e.id === id)) throw httpError(404, `unknown entry ${id}`);
  if (action === 'a11y-accept' || action === 'a11y-reject') {
    refuseBlocked(S, id);
    // As a visual decision: not while it waits for a check, nor on a render its row is not about.
    refuseChecking(S, id, action === 'a11y-accept' ? 'accept' : 'reject');
    refuseOtherRender(S, id);
  }
  // Asked before anything is read, and only for an accept with a reason or a reject with a note:
  // no spawn otherwise.
  const ask =
    (action === 'a11y-accept' && !!meta.reason) || (action === 'a11y-reject' && hasNote(meta));
  const ignore = ask ? await reportsStateAsync(P) : null;
  const ignored = ignore?.ignored ?? false;
  // a11y-review.json and a11y.json are pxsig's own files.
  const av = /** @type {A11yReviewFile} */ (readStoreJson(S.a11yReviewPath, {}, P.workspaceRoot));
  refuseUnreadableRejections(S);
  const base = /** @type {A11yBaseline} */ (readStoreJson(P.store.a11y, {}, P.workspaceRoot));
  const at = new Date().toISOString();
  const via = meta.via ?? 'dashboard';
  const ref = decisionRef();
  // This manifest's check report (check.json, a suite's check-<name>.json) is this server's own file.
  const rows = /** @type {CheckReport} */ (readJson(S.checkPath, { rows: [] })).rows;
  const row = rows.find((r) => r.id === id);
  // A decision no check report bears out any more (lib/kept-a11y.mjs: a report brought in) decides
  // nothing now: it does not protect, block or undo anything. Judged as every reader judges it.
  const suite = S.suite ?? null;
  if (av[id] && !a11yHoldsIn(av[id], id, readReports(P.store.reports, { suite, rows }), base))
    delete av[id];
  // The row a new decision is made on, in this manifest's report.
  const found = foundIn(row);
  const made = {
    suite,
    ...(row?.renderSha256 ? { render: row.renderSha256, ...(found ? { found } : {}) } : {}),
  };
  /** @type {Written | null} */
  let written = null;
  if (action === 'a11y-accept') {
    if (!row?.a11y?.violations)
      throw httpError(409, `no accessibility results for ${id}; run a check`);
    const before = base[id] ?? null;
    const after = row.a11y.violations.map((v) => v.id).sort();
    base[id] = after;
    writeA11y(P, base);
    a11yLog(P, { at, via, ref, action: 'accept', id, before, after });
    if (meta.reason) keepReason(P, { ref, log: 'a11y', id, via, reason: meta.reason }, ignored);
    // `after`: a check keeps the accept while a11y.json still holds it (lib/kept-decisions.mjs).
    av[id] = { state: 'accepted', at, ref, before, after, ...made };
    closeAfter(srv, S, 'a11y', id, 'accepted', { via, ref });
  } else if (action === 'a11y-reject') {
    agentMayClear(meta, av[id]?.state, 'rejecting');
    // Dated now, not by the leading reason (a person's older note), as a visual reject.
    av[id] = { ...rejectWithNote(srv, S, 'a11y', id, meta, ignore), at, ...made };
  } else if (action === 'a11y-unaccept') {
    // Take a rule (or every rule) off the accepted list: the report shows it as new at once.
    const current = base[id] ?? [];
    const after = current.filter((r) => meta.rule && r !== meta.rule);
    if (after.length === current.length)
      throw httpError(409, `${meta.rule ?? 'nothing'} is not on the accepted list of ${id}`);
    base[id] = after;
    writeA11y(P, base);
    a11yLog(P, {
      at,
      via,
      ref,
      action: 'unaccept',
      id,
      before: current,
      after,
      rule: meta.rule ?? null,
    });
    delete av[id];
    written = rowAccepted(S, id, after);
  } else if (action === 'a11y-unreview') {
    const prev = av[id];
    agentMayClear(meta, prev?.state);
    agentMayClearRejection(S, meta, 'a11y', id, prev);
    const current = base[id] ?? null;
    // A list changed since the accept (an unaccept, a prune, an approval) is not the accept's to
    // undo: it stays, and the answer says so. A record from before `after` restores, as it did.
    if (
      prev?.state === 'accepted' &&
      prev.after &&
      JSON.stringify(current) !== JSON.stringify(prev.after)
    )
      meta.notices?.push(LIST_LEFT(id));
    else if (prev?.state === 'accepted') {
      if (prev.before == null) delete base[id];
      else base[id] = prev.before;
      writeA11y(P, base);
      a11yLog(P, { at, via, ref, action: 'undo', id, before: current, after: prev.before });
      // A check since the accept counted the violations against the list it wrote.
      written = rowAccepted(S, id, prev.before ?? []);
    }
    delete av[id];
    closeAfter(srv, S, 'a11y', id, 'undone', { via, ref });
  } else throw httpError(404, 'unknown action');
  S.quietUntil = Date.now() + 800;
  writeJson(S.a11yReviewPath, av, { pretty: true });
  console.log(`[serve] ${S.name}: ${action} ${id} (via ${via})`);
  srv.broadcast('review', {
    project: S.name,
    ...suiteTag(S),
    id,
    a11y: av[id] ?? null,
    ...checkPatch(written, id),
  });
  // The ledger follows, as after a visual decision (serve/review.mjs).
  scheduleIntegrity(srv, S, 'decision');
  return av[id] ?? null;
}

/**
 * `pxsig a11y --prune` through the server that holds the store (lib/prune.mjs): the person
 * confirmed the plan at the terminal; the plan is pinned to a11y.json, so a decision made since
 * refuses it whole. The dashboard reloads its data.
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {RequestBody} body `{ plan, batch, reason? }`
 * @param {string} via how it reached the server (lib/guard.mjs `authorize`)
 */
export async function a11yPrune(srv, S, body, via) {
  needLock(srv, S);
  /**
   * @param {unknown} v
   * @param {number} max
   */
  const s = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);
  // pxsig's own batch name (`pxsig a11y --prune` sends one), else the server's.
  const batch = ownBatch(body.batch) ?? newBatch('prune');
  // Asked only with a reason: the reason stays beside each line's ref (lib/decisions.mjs).
  const reason = s(body.reason, 500);
  const ignored = reason ? await reportsIgnoredAsync(S.P) : false;
  // Errors carry their status (400 a bad plan, 409 a11y.json changed since it was made).
  // `applyPrune` checks the plan (`checkPlan`).
  const r = applyPrune(S.P, /** @type {import('../types/t2.js').PlanInput} */ (body.plan), {
    batch,
    reason,
    ignored,
    via,
    lockCheck: () => needLock(srv, S),
  });
  S.quietUntil = Date.now() + 800;
  console.log(
    `[serve] ${S.name}: pruned ${r.rules} accepted a11y rules from ${r.entries} entries (batch ${batch}, via ${via})`
  );
  srv.broadcast('data', { project: S.name });
  // A prune writes a11y.json only, which no file watch reschedules integrity for.
  scheduleIntegrity(srv, S, 'decision');
  return { batch, entries: r.entries, rules: r.rules };
}
