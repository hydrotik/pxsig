/**
 * serve/routes.mjs — `/__pxsig/<action>`: the route table, one line per route, and `dispatch`,
 * which walks it in the server's order. docs/server.md is the reference for every answer.
 *
 * GET takes `?project=`, POST a `project` field; either may be left out when the workspace has one
 * project, or when the id / story names its project unambiguously (the Storybook addon sends only
 * ids). Writes are same-origin, or (a check only) a project's Storybook: the CLI and the MCP use
 * checks and repairs, the Storybook addon only `check`; none of them approves. A repair that
 * writes baseline files needs a person, as a decision does (serve/repair.mjs). Decisions
 * (approve, approve-story, reject, mark-reviewed, unreview, a11y-*, rejection-dismiss, record-repair) also need the dashboard link's cookie (a page
 * opened with the link this server prints) or the CLI's token (`x-pxsig-token`, `pxsig approve
 * apply`): an agent or a script posting to the server, or reading the page, is refused with 403
 * (lib/guard.mjs). A decision's `via` in the log is what it carried (`dashboard` or `cli`); a
 * `via` in the body is ignored. An approve works for an entry with no baseline yet (a NEW entry):
 * the first render becomes its baseline, logged with `before: null`. The review routes and the
 * decisions are serve/routes-review.mjs. A project's suites (serve/suites.mjs): a decision or
 * approve-story that names a `suite`, or an entry id only a suite's manifest has, acts on that
 * suite's state, past the same guards; `suites` and `suite` read them, and a check takes `suite`.
 */
import { dirname } from 'node:path';
import { storyOf } from '../lib/entry-id.mjs';
import { readJson } from '../lib/files.mjs';
import { filterLedger } from '../lib/integrity.mjs';
import { currentReview, readReports } from '../lib/kept-decisions.mjs';
/** @import { Reports } from '../lib/kept-decisions.mjs' */
import { repairSummary } from '../lib/repair.mjs';
import { withoutNotes } from '../lib/rejections.mjs';
import {
  authorize,
  DECISIONS,
  linkSetCookie,
  mayMintTicket,
  NEEDS_LINK_CODE,
  NEEDS_LINK_RUN,
  NEEDS_PERSON,
  personVia,
  refuseRead,
  sameOriginPage,
} from '../lib/guard.mjs';
import { approving, LINK_EXPIRED } from '../lib/dashboard-link.mjs';
import { buildData } from '../report.mjs';
import { enqueue } from './checks.mjs';
import { compareOf } from './check-compare.mjs';
import { RUNTIME_GATES } from './report-rows.mjs';
/** @import { Compare } from './check-compare.mjs' */
import { gateReportRoutes } from './gate-report.mjs';
import { json, otherOrigin, readBody } from './http.mjs';
import { runIntegrity, storyIntegrity } from './integrity.mjs';
import { projectsList, stateFor } from './projects.mjs';
import {
  forRequest,
  queuedCount,
  suiteBrief,
  suiteDetail,
  suiteNames,
  suitesData,
  suiteTargets,
} from './suites.mjs';
import { linked, liveOf, reactRoutes } from './react.mjs';
import { rejectionRoutes } from './rejections.mjs';
import { recordRepairRoutes } from './record-repair.mjs';
import { repairRoutes } from './repair.mjs';
import { decide, reviewRoutes } from './routes-review.mjs';
import { entryStatus, outranks } from './status.mjs';
/** @import { IncomingMessage, ServerResponse } from 'node:http' */
/** @import { AddressInfo } from 'node:net' */
/** @import { CheckReport, ReviewFile, StoryIntegrity, StoryStatus } from '../types/t5.js' */
/** @import { Route, RouteContext, ServeContext } from '../types/serve.js' */
/** @import { IntegrityLedger } from './projects.mjs' */

/**
 * The dashboard link: the dashboard (on `tab`) with a fresh one-time ticket in its fragment.
 * @param {ServeContext} srv
 * @param {string} base
 * @param {string | boolean | null} [tab]
 */
export const dashboardLink = (srv, base, tab = null) =>
  `${base}#${tab ? `tab=${encodeURIComponent(tab)}&` : ''}ticket=${srv.links.mint()}`;

/**
 * A project's check reports (lib/kept-decisions.mjs `readReports`), read once for an answer.
 * @param {{ reviewPath: string }} S
 */
const reportsOf = (S) => readReports(dirname(S.reviewPath));

/**
 * A project's review.json (this server's own file), less the decisions the store's check reports
 * no longer bear out (lib/kept-decisions.mjs `currentReview`).
 * @param {{ reviewPath: string }} S
 * @param {Reports} [reports] its check reports, when read already
 */
export const reviewNow = (S, reports = reportsOf(S)) =>
  currentReview(/** @type {ReviewFile} */ (readJson(S.reviewPath, {})), reports);

/**
 * Per-story status for the addon's sidebar, across every project (story ids are per Storybook): each
 * story its worst entry's state (serve/status.mjs).
 * @param {ServeContext} srv
 * @param {Map<unknown, Reports>} [read] each project's check reports, when read already
 */
export function statuses(srv, read = new Map()) {
  /** @type {Record<string, StoryStatus>} */
  const out = {};
  for (const S of srv.states.values()) {
    const reports = read.get(S) ?? reportsOf(S);
    const rv = reviewNow(S, reports);
    // check.json (S.checkPath), as `readReports` read it.
    const rows = /** @type {CheckReport['rows']} */ ([...(reports.get(null)?.values() ?? [])]);
    for (const r of rows) {
      // Every row buildRow writes names its story (lib/rows.mjs).
      // No status until its first entry: every story here has one.
      const s = (out[/** @type {string} */ (r.story)] ??= {
        status: '',
        project: S.name,
        entries: [],
      });
      const { state: st, blocked } = entryStatus(r, rv[r.id]?.state);
      s.entries.push({
        id: r.id,
        mode: r.mode,
        state: st,
        ssim: /** @type {{ ssim?: number } | undefined} */ (r.metrics)?.ssim ?? null,
        reasons: r.reasons ?? [],
        ...(blocked ? { blocked: true } : {}),
      });
      if (blocked) s.blocked = true;
      if (outranks(st, s.status)) s.status = st;
    }
  }
  return out;
}

/** @type {[string, Route][]} */
const table = [
  // GET /__pxsig/events: server-sent events (`hello`, `data`, `review`, `check`, `integrity`, `watch`)
  [
    'events',
    {
      methods: 'any',
      stage: 'open',
      project: 'none',
      run({ srv, req, res }) {
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-store',
          connection: 'keep-alive',
        });
        res.write('event: hello\ndata: {}\n\n');
        // A Storybook's addon (CORS lets it read this stream): the events without reasons.
        const origin = req.headers.origin;
        if (origin && origin !== `http://${req.headers.host}`) otherOrigin.add(res);
        srv.clients.add(res);
        req.on('close', () => srv.clients.delete(res));
      },
    },
  ],
  // GET /__pxsig/projects: the workspace id and each project (name, label, root, entries, lock)
  [
    'projects',
    {
      methods: 'any',
      stage: 'open',
      project: 'none',
      run: ({ srv, res }) =>
        json(res, 200, { workspaceId: srv.ws.id, projects: projectsList(srv) }),
    },
  ],
  // GET /__pxsig/status: queue, decisions, per-story status and integrity, `approving`
  [
    'status',
    {
      methods: 'any',
      stage: 'open',
      project: 'none',
      run: ({ srv, req, res }) => {
        // Each project's check reports, read once for the answer's `review` and `stories`.
        const reports = new Map([...srv.states.values()].map((S) => [S, reportsOf(S)]));
        return json(res, 200, {
          served: true,
          workspaceId: srv.ws.id,
          projects: projectsList(srv),
          // Truthiness only: is a check (a promise) running. The parameter's type says so.
          running: [...srv.states.values()].some(
            (/** @type {{ running: unknown }} */ S) => S.running
          ),
          // The project's and its suites' (serve/suites.mjs).
          queued: [...srv.states.values()].reduce((n, S) => n + queuedCount(S), 0),
          repairing: [...srv.states.values()].some(
            (/** @type {{ repairing: unknown }} */ S) => S.repairing
          ),
          // Every project's review.json (this server's own files), merged. Without the reasons:
          // Storybook's origins read this answer; /__pxsig/data (same-origin) carries them.
          review: withoutNotes(
            /** @type {ReviewFile} */ (
              Object.assign(
                {},
                ...[...srv.states.values()].map((S) => reviewNow(S, reports.get(S)))
              )
            )
          ),
          stories: statuses(srv, reports),
          integrity: storyIntegrity(srv),
          integritySummary: Object.fromEntries(
            [...srv.states.values()]
              .filter((S) => S.integrity)
              // Filtered just above to the projects with a ledger.
              .map((S) => {
                const L = /** @type {IntegrityLedger} */ (S.integrity);
                return [S.name, { ...L.summary, setup: L.setup, generatedAt: L.generatedAt }];
              })
          ),
          dashboard: `${srv.url}/report/`,
          // Listening, so `url` is set.
          approving: approving(
            req.headers,
            srv.links,
            /** @type {string} */ (srv.url),
            srv.ws.root
          ),
        });
      },
    },
  ],
  // GET /__pxsig/suites?project=: the project's suites, each with its manifest and report in brief
  [
    'suites',
    {
      methods: 'GET',
      stage: 'open',
      project: 'query',
      run: ({ res, S }) =>
        json(res, 200, {
          project: S.name,
          suites: suiteNames(S).map((name) => suiteBrief(S, name)),
        }),
    },
  ],
  // GET /__pxsig/suite?project=&suite=: one suite's manifest entries and report
  [
    'suite',
    {
      methods: 'GET',
      stage: 'open',
      project: 'query',
      run({ res, q, S }) {
        const name = q.get('suite');
        if (!name) return json(res, 400, { error: 'suite required' });
        if (!suiteNames(S).includes(name))
          return json(res, 404, {
            error: `project "${S.name}" has no suite "${name.slice(0, 80)}" (suites: ${suiteNames(S).join(', ') || 'none'})`,
          });
        return json(res, 200, suiteDetail(S, name));
      },
    },
  ],
  // GET /__pxsig/data?project=: one project's live report
  [
    'data',
    {
      methods: 'GET',
      stage: 'open',
      project: 'query',
      // `repair`: the dashboard plan's summary, from the server's current ledger (its button);
      // `storeHeld`: whether this server holds the store lock (without it, writes are refused).
      run: ({ srv, res, S }) =>
        json(res, 200, {
          ...buildData(S.P, { live: liveOf(S), dashboard: srv.dashboardDir }),
          repair: S.integrity ? repairSummary(S.integrity) : null,
          storeHeld: !!S.lock,
          // Each suite's brief, report and width groups (serve/suites.mjs).
          suites: suitesData(S),
        }),
    },
  ],
  // GET /__pxsig/integrity?project= (also /api/integrity): the ledger; story, component, status, fresh
  [
    'integrity',
    {
      methods: 'GET',
      stage: 'open',
      project: 'query',
      async run({ srv, res, q, S }) {
        if (!S.integrity || q.get('fresh')) {
          // A run already going (startup, a file change) answers this request too: wait for it.
          if (S.integrityRunning) await S.integrityDone;
          else await runIntegrity(srv, S, 'request');
        }
        if (!S.integrity) return json(res, 503, { error: 'integrity not computed yet' });
        const story = q.get('story');
        if (story)
          return json(res, 200, {
            story,
            // The story's status across projects. Its `project` (the first project with an entry of
            // that story) is overridden: the answer is about the project asked about.
            .../** @type {Partial<StoryIntegrity>} */ (
              storyIntegrity(srv)[story] ?? { status: 'unknown' }
            ),
            project: S.name,
            entries: S.integrity.entries.filter((x) => x.story === story),
          });
        const f =
          q.get('component') || q.get('status')
            ? filterLedger(S.integrity, { component: q.get('component'), status: q.get('status') })
            : null;
        return json(res, 200, f ? { ...S.integrity, ...f } : S.integrity);
      },
    },
  ],
  // POST /__pxsig/session {ticket}: the dashboard page trades the link's ticket once for the cookie
  [
    'session',
    {
      methods: 'POST',
      stage: 'pre-auth',
      project: 'none',
      async run({ srv, req, res }) {
        if (!sameOriginPage(req.headers, `http://${req.headers.host}`))
          return json(res, 403, {
            error: 'the dashboard link is opened by the dashboard page only',
          });
        const session = srv.links.redeem((await readBody(req)).ticket);
        if (!session)
          return json(res, 403, {
            error: LINK_EXPIRED,
          });
        res.setHeader(
          'set-cookie',
          linkSetCookie(/** @type {AddressInfo} */ (srv.server.address()).port, session)
        );
        return json(res, 200, { ok: true });
      },
    },
  ],
  // POST /__pxsig/ticket: `pxsig serve --link` (a person at a terminal, the CLI's token), a new link
  [
    'ticket',
    {
      methods: 'POST',
      stage: 'pre-auth',
      project: 'none',
      run({ srv, req, res }) {
        if (!mayMintTicket(req.headers, srv.tokens)) return json(res, 403, { error: NEEDS_PERSON });
        return json(res, 200, { link: dashboardLink(srv, `${srv.url}/report/`) });
      },
    },
  ],
  // POST /__pxsig/check {ids?|story?|stories?|all?, suite?, renders?, since?|changed?, react?, runtimeGate?}:
  // queue renders + engine checks, answer 202; `renders: true` (Measure renders, the link only)
  // counts React renders in that run; `since` / `changed` compare as `pxsig check --since` does (400
  // when not valid); `runtimeGate`: the gate `pxsig check` ran with, recorded (400 when not a setting)
  [
    'check',
    {
      methods: 'POST',
      stage: 'authorized',
      project: 'split',
      async run(cx) {
        const { srv, res, body } = cx;
        // Measure renders (`renders: true`) replaces visual results: a person, with the link.
        if (body.renders === true && !linked(cx))
          return json(res, 403, { error: NEEDS_LINK_RUN, code: NEEDS_LINK_CODE });
        // Without a project, a check is split across the projects that own the ids / stories; with
        // `suite`, across the projects that have that suite (serve/suites.mjs).
        const targets = suiteTargets(
          body.project || srv.states.size === 1 ? [stateFor(srv, body)] : [...srv.states.values()],
          body
        );
        // `since` / `changed` (lib/git-ref.mjs): refused before anything is queued.
        const compares = targets.map((S) => compareOf(body, S));
        const bad = compares.find((c) => 'error' in c);
        if (bad && 'error' in bad) return json(res, 400, { error: bad.error });
        // The runtime gate `pxsig check` ran with: one of the settings, or refused.
        if (
          body.runtimeGate !== undefined &&
          !(/** @type {readonly unknown[]} */ (RUNTIME_GATES).includes(body.runtimeGate))
        )
          return json(res, 400, { error: `runtimeGate takes ${RUNTIME_GATES.join(', ')}` });
        const person = !!personVia({
          headers: cx.req.headers,
          tokens: srv.tokens,
          links: srv.links,
          port: /** @type {AddressInfo} */ (srv.server.address()).port,
          ownOrigin: `http://${cx.req.headers.host}`,
        });
        const results = [];
        for (const [i, S] of targets.entries())
          results.push(
            await enqueue(
              srv,
              S,
              body,
              /** @type {{ compare: Compare | null }} */ (compares[i]).compare,
              { person }
            )
          );
        const queued = results.flatMap((r) => r.queued);
        const skipped = results.flatMap((r) => r.skipped);
        // Split across projects, a name only one project knows is not skipped by the others.
        const named = new Set(queued.flatMap((id) => [id, storyOf(id)]));
        return json(res, 202, {
          ok: true,
          queued,
          registered: results.flatMap((r) => r.registered),
          skipped: targets.length > 1 ? skipped.filter((x) => !named.has(x.name)) : skipped,
        });
      },
    },
  ],
  // a11y-prune, approve-story (serve/routes-review.mjs)
  ...reviewRoutes,
  // react/analyse, react/skip, check/cancel (serve/react.mjs)
  ...reactRoutes,
  // rejection-dismiss (serve/rejections.mjs)
  ...rejectionRoutes,
  // gate-report, gate-report/self-check (serve/gate-report.mjs)
  ...gateReportRoutes,
  // record-repair-plan, record-repair (serve/record-repair.mjs)
  ...recordRepairRoutes,
  // repair (serve/repair.mjs)
  ...repairRoutes,
];
/** The routes by action: `create.mjs` copies them into `srv.routes`. */
export const routes = new Map(table);

/**
 * `/__pxsig/<action>`: a read from another site refused (`refuseRead`); routes that answer any
 * method; then GET (the project picked first, 405 for anything but a GET route); then POST: the
 * link's own routes, `authorize`, a name that is neither a route nor a decision refused (404), the
 * body, a check (split across projects), the project, a named route, else a decision (`decide`).
 * @param {ServeContext} srv
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 * @param {string} action
 * @param {URLSearchParams} q
 */
export async function dispatch(srv, req, res, action, q) {
  const route = srv.routes.get(action);
  /** @type {Omit<RouteContext, 'body' | 'S' | 'auth'>} */
  const cx = { srv, req, res, q, action };
  if (route?.methods === 'any' || req.method === 'GET') {
    // A page on another site starts nothing, even with a GET (lib/guard.mjs `refuseRead`).
    const refused = refuseRead({
      action,
      headers: req.headers,
      ownOrigin: `http://${req.headers.host}`,
      allowedOrigins: srv.allowedOrigins,
    });
    if (refused) return json(res, refused.status, { error: refused.error });
  }
  if (route?.methods === 'any') return route.run(/** @type {RouteContext} */ (cx));
  if (req.method === 'GET') {
    const S = stateFor(srv, { project: q.get('project'), story: q.get('story') });
    if (route?.methods === 'GET') return route.run(/** @type {RouteContext} */ ({ ...cx, S }));
    return json(res, 405, { error: 'POST only' });
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  const post = route?.methods === 'POST' ? route : undefined;
  if (post?.stage === 'pre-auth') return post.run(/** @type {RouteContext} */ (cx));
  // Same-origin, or a project's Storybook (the addon: `check` only): a page on any other origin must
  // not write. Decisions need more: the link's cookie or the CLI's token (top of this file).
  const auth = authorize({
    action,
    headers: req.headers,
    tokens: srv.tokens,
    links: srv.links,
    port: /** @type {AddressInfo} */ (srv.server.address()).port,
    ownOrigin: `http://${req.headers.host}`,
    allowedOrigins: srv.allowedOrigins,
  });
  if (!auth.ok) {
    console.error(`[serve] refused POST /__pxsig/${action}: ${auth.error}`);
    return json(res, auth.status, { error: auth.error, ...(auth.code ? { code: auth.code } : {}) });
  }
  // Only a decision reaches `decide`, so every action it handles is behind `authorize`'s person
  // check (DECISIONS); any other name is unknown, its body unread.
  if (!post && !DECISIONS.has(action)) return json(res, 404, { error: 'unknown action' });
  const body = await readBody(req);
  if (post?.project === 'split')
    return post.run(/** @type {RouteContext} */ ({ ...cx, body, auth }));
  const P = stateFor(srv, body);
  // A decision (and approve-story): the suite the body names, or the one manifest with its id
  // (serve/suites.mjs). Every other route acts on the project, whatever the body says.
  const S = !post || post.suites ? forRequest(P, body) : P;
  return (post ?? { run: decide }).run({ ...cx, body, S, auth });
}
