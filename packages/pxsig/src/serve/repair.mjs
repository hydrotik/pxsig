/**
 * serve/repair.mjs — the safe repairs, as the dashboard's button asks for them: the plan, or the
 * plan applied, its re-checks going through the server's own queue.
 */
import { reconcile, writeLedger } from '../lib/integrity.mjs';
import {
  NEEDS_LINK_CODE,
  NEEDS_PERSON_REPAIR,
  NEEDS_REPAIR_LINK,
  personVia,
} from '../lib/guard.mjs';
import {
  applyRepairs,
  DASHBOARD_PLAN,
  defaultHooks,
  planRepairs,
  WRITES_BASELINES,
} from '../lib/repair.mjs';
import { enqueue } from './checks.mjs';
import { integrityEvent } from './integrity.mjs';
import { httpError, json } from './http.mjs';
import { needLock } from './projects.mjs';
/** @import { AddressInfo } from 'node:net' */
/** @import { Route, ServeContext } from '../types/serve.js' */
/** @import { ProjectState } from './projects.mjs' */

/**
 * Safe repairs, as the dashboard's button asks: plan, or apply (never prune, never approve).
 * Without a person (`person: false`: no dashboard link, no CLI token) the steps that write
 * baseline files are planned blocked (the route refuses a request whose `only` names one).
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {{ apply?: boolean, only?: unknown, stale?: boolean, person?: boolean, personWhy?: string }} [opts] `only`:
 *   the request's, any JSON value
 */
export async function repair(
  srv,
  S,
  { apply = false, only: onlySteps, stale = false, person = false, personWhy } = {}
) {
  const only = Array.isArray(onlySteps)
    ? onlySteps.filter((/** @type {unknown} */ a) => a !== 'prune')
    : undefined;
  const ledger = await reconcile(S.ctx, { affected: S.affected });
  const plan = planRepairs(ledger, { ...DASHBOARD_PLAN, only, stale, person, personWhy });
  if (!apply) return { plan };
  needLock(srv, S);
  if (S.repairing) throw httpError(409, 'a repair is already running');
  const hooks = {
    ...defaultHooks(S.ctx, { serverUrl: srv.url }),
    // Re-checks go through this server's own queue (warm browsers), then wait for it to drain.
    /** @param {string[]} ids */
    async recheck(ids) {
      const from = S.runs;
      await enqueue(srv, S, { ids });
      while (S.running || S.queued.size)
        await (S.running ?? new Promise((r) => setTimeout(r, 200)));
      // A run that failed (Storybook down, a broken index) recorded nothing: say so.
      if (S.lastFailure && S.lastFailure.seq > from) throw new Error(S.lastFailure.error);
      return { via: 'server' };
    },
  };
  S.repairing = applyRepairs(S.ctx, plan, {
    hooks,
    via: 'dashboard',
    reconcileOpts: { affected: S.affected },
  });
  try {
    const res = await S.repairing;
    S.integrity = res.ledger;
    writeLedger(S.ctx, res.ledger);
    srv.broadcast('integrity', integrityEvent(S.name, res.ledger));
    srv.broadcast('data', { project: S.name });
    console.log(
      `[serve] ${S.name}: repair: ${res.steps.map((s) => `${s.action} → ${s.result}`).join(' · ') || 'nothing to do'}`
    );
    return { plan, applied: res.steps, summary: res.ledger.summary };
  } finally {
    S.repairing = null;
  }
}

/**
 * POST /__pxsig/repair {apply?, only?, stale?}: the safe repairs, planned or applied (never
 * prunes). The steps that write baseline files are a person's (`personVia`): without one they are
 * planned blocked, and a request that names one in `only` with `apply` is refused (403).
 * @type {[string, Route][]}
 */
export const repairRoutes = [
  [
    'repair',
    {
      methods: 'POST',
      stage: 'authorized',
      project: 'body',
      async run({ srv, req, res, body, S }) {
        // Repairs that write baseline files are a person's: the dashboard link or the CLI's token.
        const person = !!personVia({
          headers: req.headers,
          tokens: srv.tokens,
          links: srv.links,
          port: /** @type {AddressInfo} */ (srv.server.address()).port,
          ownOrigin: `http://${req.headers.host}`,
        });
        const apply = body.apply === true;
        const named =
          Array.isArray(body.only) &&
          body.only.some((/** @type {unknown} */ a) => WRITES_BASELINES.includes(String(a)));
        const browser = !!(req.headers.origin || req.headers['sec-fetch-site']);
        // What a blocked step, or the refusal, tells the caller: a page gets the link's wording.
        const personWhy = browser ? NEEDS_REPAIR_LINK : NEEDS_PERSON_REPAIR;
        if (apply && !person && named) {
          console.error(`[serve] refused POST /__pxsig/repair: no person for a baseline write`);
          return json(
            res,
            403,
            browser ? { error: personWhy, code: NEEDS_LINK_CODE } : { error: personWhy }
          );
        }
        return json(
          res,
          200,
          await repair(srv, S, {
            apply,
            only: body.only,
            stale: body.stale === true,
            person,
            personWhy,
          })
        );
      },
    },
  ],
];
