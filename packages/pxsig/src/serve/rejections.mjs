/**
 * serve/rejections.mjs — open rejections through the server (lib/rejections.mjs): a reject's
 * reason, the rule that an assistant (the MCP's token) may not clear a person's rejection, the
 * closes that decisions and checks make, and `POST /__pxsig/rejection-dismiss`. Each change is a
 * `rejection` event `{ project, id, kind, record | null }`.
 */
import { decisionRef } from '../lib/approvals.mjs';
import { notKept, reportsIgnoredAsync } from '../lib/decisions.mjs';
/** @import { IgnoreState } from '../lib/decisions.mjs' */
import { isEntryId } from '../lib/entry-id.mjs';
import { readCurrentReview } from '../lib/kept-decisions.mjs';
import { readCurrentA11yReview } from '../lib/kept-a11y.mjs';
import {
  afterCheck,
  byPerson,
  closeRejection,
  lead,
  openRejection,
  readRejections,
  readRejectionsToWrite,
  sanitizeNote,
} from '../lib/rejections.mjs';
import { packetFor, refreshPackets } from '../lib/rejections/packet.mjs';
import { httpError, json } from './http.mjs';
import { needLock } from './projects.mjs';
import { knownIds } from './suites.mjs';
/** @import { CheckRow } from '../types.js' */
/** @import { CheckReport, DecisionMeta } from '../types/t5.js' */
/**
 * @import { AfterCheck, DiffFn, Rejection, RejectionClose, RejectionKind } from '../types/rejections.js'
 */
/** @import { Route, ServeContext } from '../types/serve.js' */
/** @import { ProjectState } from './projects.mjs' */

/**
 * Refuse (409) a decision while rejections.json cannot be read: a later open or close would then
 * fail (409) after the decision's other writes.
 * @param {ProjectState} S
 */
export const refuseUnreadableRejections = (S) => void readRejectionsToWrite(S.P);

/**
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {RejectionKind} kind
 * @param {string} id
 * @param {Rejection | null} record
 */
const tell = (srv, S, kind, id, record) =>
  srv.broadcast('rejection', { project: S.name, id, kind, record });

/**
 * Whether a reject carries a note: only then is git asked whether it may be kept
 * (lib/decisions.mjs `reportsIgnoredAsync`), before the caller reads its files. A reject without
 * one spawns nothing and awaits nothing.
 * @param {DecisionMeta} meta
 */
export const hasNote = (meta) => sanitizeNote(meta.note) != null;

/**
 * A reject: its reason (sanitized) opens the rejection, or is added to the open one; while git does
 * not say the store's reports/ is ignored the rejection opens with no note and the decision says so
 * (`noteKept: false`, and one line in the server's log). Answers the decision the review file
 * keeps: the leading reason's via, ref and note, so an assistant's note on a person's rejection
 * leaves the person's decision in place (its `at` too, but serve/review.mjs dates a visual reject
 * when it is made).
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {RejectionKind} kind
 * @param {string} id
 * @param {DecisionMeta} meta
 * @param {IgnoreState | null} ignore `reportsStateAsync(S.P)`, asked when `hasNote(meta)`: a note
 *   not kept is said in the log line and in `meta.notices`, the answer's notice (serve/routes-review.mjs)
 * @returns {{ state: 'rejected', at: string, via: string, ref: string, note?: string, noteKept?: false }}
 */
export function rejectWithNote(srv, S, kind, id, meta, ignore) {
  const ignored = ignore?.ignored ?? false;
  const note = sanitizeNote(meta.note);
  const r = openRejection(S.P, kind, id, { via: meta.via ?? 'dashboard', note, ignored });
  tell(srv, S, kind, id, r);
  void packetsLater(
    srv,
    S,
    async (diff, yes) => [
      {
        kind,
        id,
        ...(await packetFor(S.P, kind, id, { diff, ignored: yes, suite: S.suite ?? null })),
      },
    ],
    note ? ignored : null
  );
  if (note && !ignored) {
    const said = notKept(S.P, 'Note', ignore);
    meta.notices?.unshift(said);
    console.error(`[serve] ${S.name}: ${said}`);
  }
  const n = lead(r.notes);
  return {
    state: 'rejected',
    at: n.at,
    via: n.via,
    ref: n.ref,
    ...(n.note ? { note: n.note } : {}),
    ...(note && !ignored ? { noteKept: /** @type {const} */ (false) } : {}),
  };
}

/**
 * Refuses (403) an assistant's (`via: mcp`) clearing of a rejection a person made: the decision
 * on file, or the open rejection, when a person gave its reason.
 * @param {ProjectState} S
 * @param {DecisionMeta} meta
 * @param {RejectionKind} kind
 * @param {string} id
 * @param {{ state: string, via?: string } | undefined} decision
 */
export function agentMayClearRejection(S, meta, kind, id, decision) {
  if (meta.via !== 'mcp') return;
  const person =
    (decision?.state === 'rejected' && decision.via !== 'mcp') ||
    byPerson(readRejections(S.P)[kind][id]);
  if (person)
    throw httpError(
      403,
      // No terminal command rejects or clears a rejection: the dashboard only.
      "clearing a person's rejection needs a person: use the dashboard"
    );
}

/**
 * Close `id`'s open rejection of `kind` after a decision; tells the dashboard when one closed.
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {RejectionKind} kind
 * @param {string} id
 * @param {RejectionClose} as
 * @param {{ via?: string | null, ref?: string | null }} [by]
 */
export function closeAfter(srv, S, kind, id, as, by = {}) {
  if (closeRejection(S.P, kind, id, as, by)) tell(srv, S, kind, id, null);
}

/**
 * After the server's re-check: the checks of the open rejections, and the closes.
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {Iterable<CheckRow>} rows
 */
export function rejectionsAfterCheck(srv, S, rows) {
  const list = [...rows];
  /** @type {AfterCheck} */
  // Known: every entry of the project, in its manifest or a suite's (serve/suites.mjs).
  const r = afterCheck(S.P, list, { known: knownIds(S) });
  if (r.notUpdated) console.error(`[serve] ${S.name}: ${r.notUpdated}`);
  for (const c of r.closed) tell(srv, S, c.kind, c.id, null);
  for (const c of r.checked) tell(srv, S, c.kind, c.id, c.record);
  if (r.checked.length)
    void packetsLater(srv, S, (diff, ignored) =>
      refreshPackets(S.P, r, { diff, ignored, rows: list, entries: S.manifest.stories })
    );
}

/**
 * Whether the store's reports/ is git-ignored, for a packet: what git said for the reject's note,
 * else the last integrity pass's `reports-not-ignored` finding (lib/integrity/problems.mjs), else
 * git without blocking. A reject with no note starts no git of its own.
 * @param {ProjectState} S
 * @param {boolean | null} known
 */
function ignoredFor(S, known) {
  if (known != null) return known;
  if (S.integrity?.setup) return !S.integrity.setup.some((x) => x.code === 'reports-not-ignored');
  return reportsIgnoredAsync(S.P);
}

/** Each project's packet work, one job after another (a WeakMap: no ProjectState field). */
/** @type {WeakMap<ProjectState, Promise<void>>} */
const queues = new WeakMap();

/**
 * Write or refresh packets after the answer has gone (a reject stays as fast as it was), one job
 * per project at a time, under the store lock; each written packet is a `rejection` event with
 * its record. A failure leaves the rejection standing, says why in the record (`packetError`)
 * and logs one line with no path.
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {(diff: DiffFn, ignored: boolean) => Promise<{ kind: RejectionKind, id: string, record: Rejection | null, error: unknown }[]>} job
 * @param {boolean | null} [known] what git said for this reject's note, when it had one
 */
export function packetsLater(srv, S, job, known = null) {
  /** @type {DiffFn} */
  const diff = (a, b, mask) => srv.rust('diff', { a, b, mask });
  const run = async () => {
    try {
      needLock(srv, S);
      for (const p of await job(diff, await ignoredFor(S, known))) {
        if (p.record) tell(srv, S, p.kind, p.id, p.record);
        if (p.error) {
          const e = /** @type {{ code?: unknown, name?: unknown } | null} */ (p.error);
          const why = [e?.code, e?.name].find((x) => typeof x === 'string') ?? 'error';
          console.error(`[serve] ${S.name}: packet of ${p.id} not written (${why})`);
        }
      }
    } catch (e) {
      // needLock's 409, or a store file that could not be read: the rejection stands.
      const status = /** @type {{ status?: unknown }} */ (e).status;
      console.error(
        `[serve] ${S.name}: packets not written (${typeof status === 'number' ? status : 'error'})`
      );
    }
  };
  const next = (queues.get(S) ?? Promise.resolve()).then(run);
  queues.set(S, next);
  return next;
}

/** How long the server's stop() waits for packet jobs before it goes on without them. */
export const SETTLE_MS = 3000;

/**
 * Whether every packet job of `S` queued so far, and any queued while waiting, finished within
 * `ms`. The server's stop() waits for it before it lets go of the store lock and the engine the
 * jobs use; a job still running then (a git or engine call that does not answer) is left behind,
 * as a stop used to leave every job, so a Ctrl+C never waits longer than this.
 * @param {ProjectState} S
 * @param {number} [ms]
 * @returns {Promise<boolean>}
 */
export async function packetsSettled(S, ms = SETTLE_MS) {
  const all = async () => {
    /** @type {Promise<void> | undefined} */
    let seen;
    // A job never rejects (run() above catches), so each await only waits.
    for (let p = queues.get(S); p && p !== seen; p = queues.get(S)) {
      seen = p;
      await p;
    }
    return true;
  };
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {Promise<boolean>} */
  const late = new Promise((ok) => {
    timer = setTimeout(() => ok(false), ms);
  });
  try {
    return await Promise.race([all(), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * POST /__pxsig/rejection-dismiss {id, kind}: a person closes an open rejection after a re-check,
 * with no decision on the entry. A decision (lib/guard.mjs DECISIONS), never an assistant's.
 * @type {[string, Route][]}
 */
export const rejectionRoutes = [
  [
    'rejection-dismiss',
    {
      methods: 'POST',
      stage: 'authorized',
      project: 'body',
      run({ srv, res, body, S, auth }) {
        const { id, kind } = body;
        if (!isEntryId(id)) return json(res, 400, { error: 'bad id' });
        if (kind !== 'visual' && kind !== 'a11y')
          return json(res, 400, { error: 'kind is visual or a11y' });
        needLock(srv, S);
        // A file that cannot be read refuses (409) rather than reading as no open rejection.
        if (!readRejectionsToWrite(S.P)[kind][id])
          return json(res, 404, { error: `no open rejection of ${id}` });
        // review.json and a11y-review.json are this server's own files; a decision counts only
        // while a check report bears it out (lib/kept-decisions.mjs, lib/kept-a11y.mjs).
        const decisions =
          kind === 'visual'
            ? readCurrentReview(S.P.store.reports)
            : readCurrentA11yReview(S.P.store.reports, S.P.store.a11y);
        if (decisions[id]?.state === 'rejected')
          return json(res, 409, { error: `${id} is rejected now: undo the rejection instead` });
        // A decision (lib/guard.mjs DECISIONS): `authorize` let it through only with its `via` set.
        const via = /** @type {string} */ (auth.via);
        closeAfter(srv, S, kind, id, 'dismissed', { via, ref: decisionRef() });
        console.log(`[serve] ${S.name}: rejection-dismiss ${id} (via ${via})`);
        return json(res, 200, { ok: true, project: S.name, id, kind });
      },
    },
  ],
];
