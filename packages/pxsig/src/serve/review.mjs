/**
 * serve/review.mjs — visual decisions through the server: approve (the latest render becomes the
 * baseline), reject (with an optional reason: serve/rejections.mjs), mark-reviewed (a person vouches
 * for a passing baseline no person approved; nothing is written but the log line), unreview (an
 * approval's undo, a review's, or a rejection's), and approving a whole story at once. An approval
 * or an undo closes the entry's open rejection.
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  decisionRef,
  headOf,
  readLog,
  newBatch,
  PERSON_VIA,
  paths,
  record,
  sha256,
  snapshot,
  undo,
} from '../lib/approvals.mjs';
import { reportsIgnoredAsync, reportsStateAsync } from '../lib/decisions.mjs';
import { reviewState } from '../lib/integrity/unreviewed.mjs';
import { BY_STORY_OFF, byStory, storySkip } from '../lib/approvals/story.mjs';
import { readJson, writeJson } from '../lib/files.mjs';
import { blockedSay } from '../lib/mask-words.mjs';
import { boxesFile } from '../lib/capture/boxes.mjs';
import { textSettings } from '../lib/text/config.mjs';
import { NEEDS_PERSON } from '../lib/guard.mjs';
import { blockedReasons } from '../lib/mask-words.mjs';
import { LIST_LEFT } from '../lib/kept-decisions.mjs';
import { enqueue } from './checks.mjs';
import { httpError } from './http.mjs';
import { scheduleIntegrity } from './integrity.mjs';
import { needLock } from './projects.mjs';
import { agentMayClearRejection, closeAfter, hasNote, rejectWithNote } from './rejections.mjs';
import { checkPatch, updateCheckRows } from './report-rows.mjs';
import { serialise } from './serialise.mjs';
/**
 * @import { A11yBaseline, CheckReport, DecisionMeta, ReviewEntry, ReviewFile } from '../types/t5.js'
 */
/** @import { ServeContext } from '../types/serve.js' */
/** @import { ProjectState } from './projects.mjs' */
/** @import { Written } from './report-rows.mjs' */

/**
 * An agent clears its own kind of decision only: never a person's approval, review or accept. With
 * `rejecting`, the same for a reject over one: it would replace the person's decision, and a later
 * unreview of the rejection would erase it.
 * @param {DecisionMeta} meta
 * @param {string | undefined} state
 * @param {'clearing' | 'rejecting'} [verb]
 */
export const agentMayClear = (meta, state, verb = 'clearing') => {
  /** @type {Record<string, string>} */
  const what = { approved: 'an approval', accepted: 'an accept', reviewed: 'a review' };
  if (meta.via === 'mcp' && state && what[state])
    throw httpError(
      403,
      // Undoing an approval or a review has a terminal command (`pxsig approve undo`); rejecting has
      // none, and no terminal command accepts one entry's violations alone (`pxsig check --update
      // --only <id>` also writes its baseline): the dashboard only.
      (state === 'approved' || state === 'reviewed') && verb === 'clearing'
        ? `clearing ${what[state]} ${NEEDS_PERSON.slice('approving '.length)}`
        : `${verb} ${what[state]} needs a person: use the dashboard`
    );
};

/**
 * Mid-check, latest/ and check.json are being replaced: a decision now would bake in the old.
 * @param {ProjectState} S
 * @param {string} id
 * @param {string} verb what the person does once the check finishes
 */
function refuseChecking(S, id, verb) {
  if (S.checking?.has(id) || S.queued.has(id))
    throw httpError(409, `${id} is being re-checked; ${verb} it once the check finishes`);
}

/**
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {string} id
 * @param {DecisionMeta} [meta]
 */
export async function approve(srv, S, id, meta = {}) {
  needLock(srv, S);
  const { P, manifest } = S;
  const e = manifest.stories.find((s) => s.id === id);
  if (!e) throw httpError(404, `unknown entry ${id}`);
  const latest = join(P.store.latest, `${id}.png`);
  if (!existsSync(latest)) throw httpError(409, `no latest render for ${id}; run a check`);
  refuseChecking(S, id, 'approve');
  // A render that failed (an error page, a timeout) left the previous image behind, not this story.
  // check.json is pxsig's own file (the fallback has its `rows`), read once: the entry's row cannot
  // change while it is approved (not queued, not checking, checked above).
  const report = /** @type {CheckReport} */ (readJson(S.checkPath, { rows: [] }));
  const current = report.rows.find((r) => r.id === id);
  if (current?.error)
    throw httpError(
      409,
      `${id} did not render (${current.error}); fix it and re-check before approving`
    );
  // Masks no approval passes (crates/pxsig-cli/src/batch/masks.rs): the engine refuses too.
  if (current?.masksBlocked)
    throw httpError(
      409,
      `${id}: ${blockedReasons(current).join('; ')}: no approval passes it until the masks are smaller`
    );
  // A passing entry has no change to approve: approving it would write its latest render over the
  // baseline unasked (the inspector's A key once did). A baseline no person approved is cleared
  // with Mark reviewed, which writes no image.
  if (current?.pass && !current.new && !current.changed)
    throw httpError(409, `${id} passes: nothing to approve`);
  const batch = meta.batch ?? newBatch(meta.via ?? 'dashboard');
  // The log line's HEAD, read beside the engine call instead of blocking the event loop.
  const head = headOf(P.workspaceRoot);
  // Awaited after the capture; a capture that throws first must not leave it unhandled.
  head.catch(() => {});
  // No baseline yet (a NEW entry): nothing to snapshot, `before` is null and undo removes the file.
  const { before } = snapshot(P, e, batch);
  // A .psig output carries the render itself as the baseline image, and the environment of that
  // render (the row's, from the check that made it), never this server's or the approver's.
  const renderEnv = current?.env ? (report.envs?.[current.env] ?? null) : null;
  const res = await srv.rust('capture', {
    png: latest,
    out: resolve(P.workspaceRoot, e.sig),
    grid: e.grid ?? manifest.grid ?? 64,
    minCellPx: e.grid ? undefined : manifest.minCellPx,
    detail: e.detail !== false && manifest.detail !== false,
    entry: { id: e.id, story: e.story ?? null, mode: e.mode ?? null, state: e.state ?? null },
    ...(renderEnv ? { env: renderEnv } : {}),
    // The approved render's text record, stored as the baseline's `boxes` section; none with text
    // capture off now, whatever an earlier render left.
    ...(textSettings(P.config).on && existsSync(boxesFile(latest))
      ? { boxes: boxesFile(latest) }
      : {}),
  });
  // The a11y baseline follows the approved render; the old list is kept so an undo can put it
  // back, and the new one so that undo leaves a list written since (an accept) alone.
  /** @type {string[] | null | undefined} */
  let a11yBefore;
  /** @type {string[] | undefined} */
  let a11yAfter;
  if (current?.a11y?.violations) {
    // a11y.json is pxsig's own file: entry id → accepted rule ids.
    const base = /** @type {A11yBaseline} */ (readJson(P.store.a11y, {}));
    a11yBefore = base[id] ?? null;
    a11yAfter = current.a11y.violations.map((v) => v.id).sort();
    base[id] = a11yAfter;
    writeJson(P.store.a11y, base, { pretty: true });
  }
  const logged = record(P, e, {
    batch,
    via: meta.via ?? 'dashboard',
    reason: meta.reason ?? null,
    // Asked only with a reason (the dashboard sends none): no spawn otherwise.
    ignored: meta.reason ? await reportsIgnoredAsync(P) : false,
    kind: meta.kind ?? null,
    // A masks change is logged as one, with what changed, however it was approved.
    masks: current?.masksChanged ?? null,
    before,
    gitHead: await head,
  });
  return {
    ...res,
    batch,
    ref: logged.ref,
    after: logged.after,
    ...(a11yBefore !== undefined ? { a11yBefore, a11yAfter } : {}),
  };
}

/**
 * Undo one approval made through the server: restore that entry's previous baseline from the
 * batch snapshot (a first baseline goes to trash/), put its a11y baseline back, and log it like
 * `pxsig approve undo`. Refuses, changing nothing, when the baseline was rewritten since.
 * @param {ProjectState} S
 * @param {string} id
 * @param {ReviewEntry & { batch: string }} entry the approval's review.json entry
 * @param {string} [via]
 * @param {string[]} [notices] what the answer tells the person (an accepted list left as it is)
 */
export function unapprove(S, id, entry, via = 'dashboard', notices = []) {
  const { P, manifest } = S;
  const e = manifest.stories.find((s) => s.id === id);
  if (!e) throw httpError(404, `unknown entry ${id}`);
  const before = sha256(paths(P, e).sig);
  const res = undo(P, manifest, entry.batch, {
    git: false,
    ids: [id],
  });
  if (res.refused.length) throw httpError(409, `cannot undo ${id}: ${res.refused[0].why}`);
  if (!res.restored.length && !res.removed.length && !res.unchanged.length)
    throw httpError(409, `cannot undo ${id}: nothing in batch ${entry.batch} to restore`);
  // Already the bytes before the approval (`unchanged`): nothing was written, so nothing is logged.
  if (!res.unchanged.length)
    record(P, e, {
      batch: `${entry.batch}-undo`,
      via: 'undo',
      undo: { in: 'dashboard', from: 'snapshot' },
      before,
      person: PERSON_VIA.has(via),
    });
  if ('a11yBefore' in entry) {
    const base = /** @type {A11yBaseline} */ (readJson(P.store.a11y, {}));
    // A list changed since the approval (an accept, an unaccept or a prune after a check that
    // kept it) is not the approval's to undo: it stays, and the answer says so. A record from
    // before `a11yAfter` restores, as it did (a check drops such a record: lib/kept-decisions.mjs).
    if (entry.a11yAfter && JSON.stringify(base[id] ?? null) !== JSON.stringify(entry.a11yAfter))
      notices.push(LIST_LEFT(id));
    else {
      if (entry.a11yBefore == null) delete base[id];
      else base[id] = entry.a11yBefore;
      writeJson(P.store.a11y, base, { pretty: true });
    }
  }
}

/**
 * "Mark reviewed": a person looked at a baseline no person approved, whose entry passes its last
 * check, and vouches for it as it is (docs/integrity.md, "Unreviewed baselines"). The request names
 * the bytes the dashboard showed (`sha256`); other bytes are refused, and so are bytes the last
 * check did not compare (its row's `baselineSha256`): a baseline written since, outside pxsig,
 * keeps the old row's pass and images, which say nothing of it. One log line, `kind: review`,
 * `before` = `after`: no baseline, snapshot or accepted list is written.
 * @param {ProjectState} S
 * @param {string} id
 * @param {DecisionMeta} meta
 */
async function markReviewed(S, id, meta) {
  // The bytes the page showed: without them there is nothing to vouch for.
  if (!/^[0-9a-f]{64}$/.test(String(meta.sha256))) throw httpError(400, 'sha256 required');
  const { P, manifest } = S;
  const e = manifest.stories.find((s) => s.id === id);
  if (!e) throw httpError(404, `unknown entry ${id}`);
  // First: from here to the log line nothing yields, so the bytes checked are the bytes logged.
  const gitHead = await headOf(P.workspaceRoot);
  refuseChecking(S, id, 'mark');
  const hash = sha256(paths(P, e).sig);
  if (!hash) throw httpError(409, `${id} has no baseline: approve its first render instead`);
  if (meta.sha256 !== hash)
    throw httpError(409, `${id}: its baseline changed since it was shown; look at it again`);
  // check.json is pxsig's own file.
  const row = /** @type {CheckReport} */ (readJson(S.checkPath, { rows: [] })).rows.find(
    (r) => r.id === id
  );
  if (!row?.pass || row.error || row.skipped || row.new || row.changed)
    throw httpError(
      409,
      `${id} does not pass its last check: approve or reject its render instead`
    );
  // A pass on a retry shows the failed first render, and a check keeps no review on it.
  if (row.flaky) throw httpError(409, `${id} passed only on a retry: re-check it first`);
  if (row.baselineSha256 !== hash)
    throw httpError(
      409,
      `${id}: its last check did not compare this baseline (written since, or checked before 0.7.8); re-check it first`
    );
  if (
    reviewState(
      readLog(P).filter((l) => l.id === id),
      hash
    ).reviewed
  )
    throw httpError(409, `${id}: this baseline is already reviewed`);
  const batch = newBatch(meta.via ?? 'dashboard');
  const logged = record(P, e, {
    batch,
    via: meta.via ?? 'dashboard',
    kind: 'review',
    before: hash,
    gitHead,
  });
  return { batch, ref: logged.ref, after: logged.after };
}

/**
 * Undo a review (`unreview` on an entry marked reviewed): an undo line voids it
 * (lib/integrity/unreviewed.mjs). Nothing was written, so nothing is restored.
 * @param {ProjectState} S
 * @param {string} id
 * @param {string} batch the review's batch
 * @param {string} via
 */
function unmarkReviewed(S, id, batch, via) {
  const e = S.manifest.stories.find((s) => s.id === id);
  if (!e) throw httpError(404, `unknown entry ${id}`);
  record(S.P, e, {
    batch: `${batch}-undo`,
    via: 'undo',
    kind: 'review',
    undo: { in: 'dashboard', from: 'none' },
    before: sha256(paths(S.P, e).sig),
    person: PERSON_VIA.has(via),
  });
}

/**
 * One visual decision, after the project's earlier ones (serve/serialise.mjs): it reads
 * review.json, awaits the capture, and writes the file back.
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {string} action `approve`, `reject`, `mark-reviewed` or `unreview`
 * @param {string} id
 * @param {DecisionMeta} [meta]
 */
export const review = (srv, S, action, id, meta = {}) =>
  serialise(S.reviewPath, () => decide(srv, S, action, id, meta));

/**
 * Masks no approval passes (`masksBlocked` on the entry's row): no decision is recorded on the
 * entry, approve, reject or an a11y one; the author fixes it (lib/mask-words.mjs `blockedSay`).
 * @param {ProjectState} S
 * @param {string} id
 */
export function refuseBlocked(S, id) {
  // check.json is pxsig's own file.
  const row = /** @type {CheckReport} */ (readJson(S.checkPath, { rows: [] })).rows.find(
    (r) => r.id === id
  );
  if (row?.masksBlocked && !row.pass) throw httpError(409, `${id}: ${blockedSay(row)}`);
}

/**
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {string} action
 * @param {string} id
 * @param {DecisionMeta} meta
 */
async function decide(srv, S, action, id, meta) {
  needLock(srv, S);
  if (action !== 'unreview') refuseBlocked(S, id);
  // Asked before anything is read, and only for a reject with a note: no spawn otherwise.
  const ignore = action === 'reject' && hasNote(meta) ? await reportsStateAsync(S.P) : null;
  // review.json is this server's own file.
  const rv = /** @type {ReviewFile} */ (readJson(S.reviewPath, {}));
  /** @type {Written | null} */
  let written = null;
  if (action === 'approve') {
    rv[id] = {
      state: 'approved',
      at: new Date().toISOString(),
      ...(await approve(srv, S, id, meta)),
    };
    // The report says so too, so its counts (failed, changed) agree with the review.
    written = updateCheckRows(S, (r) =>
      r.id === id
        ? // `approve` just above set the batch.
          { ...r, approved: { at: rv[id].at, batch: /** @type {string} */ (rv[id].batch) } }
        : null
    );
    closeAfter(srv, S, 'visual', id, 'approved', { via: meta.via ?? 'dashboard', ref: rv[id].ref });
  } else if (action === 'reject') {
    agentMayClear(meta, rv[id]?.state, 'rejecting');
    rv[id] = rejectWithNote(srv, S, 'visual', id, meta, ignore);
  } else if (action === 'mark-reviewed') {
    // Not over another decision: its undo would close a rejection nobody undid.
    if (rv[id] && rv[id].state !== 'reviewed')
      throw httpError(409, `${id} has a decision (${rv[id].state}): undo it first`);
    rv[id] = {
      state: 'reviewed',
      at: new Date().toISOString(),
      ...(await markReviewed(S, id, meta)),
    };
  } else if (action === 'unreview') {
    agentMayClear(meta, rv[id]?.state);
    agentMayClearRejection(S, meta, 'visual', id, rv[id]);
    if (rv[id]?.state === 'approved' && rv[id].batch) {
      // An approval with its batch: checked just above.
      unapprove(
        S,
        id,
        /** @type {ReviewEntry & { batch: string }} */ (rv[id]),
        meta.via ?? 'dashboard',
        meta.notices
      );
      // A check since the approval (which kept it: lib/kept-decisions.mjs) compared the render
      // with the approved baseline, now gone: check the entry again against the restored one.
      const row = /** @type {CheckReport} */ (readJson(S.checkPath, { rows: [] })).rows.find(
        (r) => r.id === id
      );
      if (row && row.approved?.batch !== rv[id].batch)
        void enqueue(srv, S, { ids: [id], via: 'undo' }).catch((/** @type {Error} */ e) =>
          console.error(`[serve] ${S.name}: re-check after undoing ${id}: ${e.message}`)
        );
    } else if (rv[id]?.state === 'reviewed' && rv[id].batch)
      unmarkReviewed(S, id, rv[id].batch, meta.via ?? 'dashboard');
    delete rv[id];
    closeAfter(srv, S, 'visual', id, 'undone', {
      via: meta.via ?? 'dashboard',
      ref: decisionRef(),
    });
    written = updateCheckRows(S, (r) =>
      r.id === id && r.approved ? (({ approved: _approved, ...rest }) => rest)(r) : null
    );
  } else throw httpError(404, 'unknown action');
  S.quietUntil = Date.now() + 800;
  writeJson(S.reviewPath, rv, { pretty: true });
  console.log(`[serve] ${S.name}: ${action} ${id} (via ${meta.via ?? 'dashboard'})`);
  srv.broadcast('review', {
    project: S.name,
    id,
    entry: rv[id] ?? null,
    ...checkPatch(written, id),
  });
  // The ledger follows (its unreviewed count, the entry's state): a decision that writes no
  // baseline (Mark reviewed, Reject, an undone review) is seen by no file watch (serve/watch.mjs).
  scheduleIntegrity(srv, S, 'decision');
  return rv[id] ?? null;
}

/**
 * Approve every entry of one story that waits for a decision (each mode and state), in one batch:
 * a person's single click in the dashboard, with `approvals.byStory` on. Entries that passed, did not render, were rejected or
 * are already approved are left out, with why. Each approval is logged and undone like any other.
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {string} story
 * @param {DecisionMeta} [meta]
 */
export async function approveStory(srv, S, story, meta = {}) {
  if (!byStory(S.P.config)) throw httpError(403, BY_STORY_OFF);
  return serialise(S.reviewPath, () => approveEach(srv, S, story, meta));
}

/**
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {string} story
 * @param {DecisionMeta} meta
 */
async function approveEach(srv, S, story, meta) {
  needLock(srv, S);
  if (!S.running) S.reload();
  const entries = S.manifest.stories.filter((e) => (e.story ?? e.id) === story);
  if (!entries.length) throw httpError(404, `unknown story ${story}`);
  const rows = new Map(
    /** @type {CheckReport} */ (readJson(S.checkPath, { rows: [] })).rows.map((r) => [r.id, r])
  );
  const rv = /** @type {ReviewFile} */ (readJson(S.reviewPath, {}));
  const batch = meta.batch ?? newBatch(meta.via ?? 'dashboard');
  /** @type {string[]} */
  const approved = [];
  /** @type {{ id: string, why: string }[]} */
  const skipped = [];
  for (const e of entries) {
    const why = storySkip(rv[e.id]?.state, rows.get(e.id));
    if (why) {
      skipped.push({ id: e.id, why });
      continue;
    }
    try {
      await decide(srv, S, 'approve', e.id, { ...meta, batch });
      approved.push(e.id);
    } catch (err) {
      // review throws Errors (httpError, or the engine's).
      skipped.push({ id: e.id, why: /** @type {Error} */ (err).message });
    }
  }
  console.log(
    `[serve] ${S.name}: approve story ${story}: ${approved.length} approved, ${skipped.length} left (batch ${batch})`
  );
  return { story, batch, approved, skipped };
}
