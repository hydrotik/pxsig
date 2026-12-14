/**
 * serve/routes-review.mjs — the review routes of `/__pxsig/<action>` (serve/routes.mjs walks them):
 * `a11y-prune`, `approve-story` and `decide`, the decision on one entry by its id. Decisions
 * (approve, approve-story, reject, mark-reviewed, unreview, a11y-*, rejection-dismiss, record-repair)
 * need the dashboard link's cookie or the CLI's token (serve/routes.mjs, lib/guard.mjs).
 */
import { ownBatch } from '../lib/approvals.mjs';
import { a11yPrune, a11yReview } from './a11y.mjs';
import { approveStory } from './approve-batch.mjs';
import { json } from './http.mjs';
import { review } from './review.mjs';
/** @import { Route, RouteContext } from '../types/serve.js' */

/** @type {[string, Route][]} */
export const reviewRoutes = [
  // POST /__pxsig/a11y-prune {plan, batch, reason?}: `pxsig a11y --prune`, the CLI's token only
  [
    'a11y-prune',
    {
      methods: 'POST',
      stage: 'authorized',
      project: 'body',
      run: async ({ srv, res, body, S, auth }) =>
        // A decision (lib/guard.mjs DECISIONS): `authorize` let it through only with its `via` set.
        json(res, 200, {
          ok: true,
          project: S.name,
          ...(await a11yPrune(srv, S, body, /** @type {string} */ (auth.via))),
        }),
    },
  ],
  // POST /__pxsig/approve-story {story, reason?}: every entry of a story that waits, one batch
  [
    'approve-story',
    {
      methods: 'POST',
      stage: 'authorized',
      project: 'body',
      async run({ srv, res, body, S, auth }) {
        const { story } = body;
        if (typeof story !== 'string' || !/^[a-z0-9-]+--[a-z0-9-]+$/.test(story))
          return json(res, 400, { error: 'bad story' });
        /**
         * @param {unknown} v
         * @param {number} max
         */
        const s = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined);
        // `via` is how the decision reached the server (the token it carried), never the body's word.
        return json(res, 200, {
          ok: true,
          project: S.name,
          ...(await approveStory(srv, S, story, { via: auth.via, reason: s(body.reason, 500) })),
        });
      },
    },
  ],
];

/** The kinds an approval may carry: `pxsig approve apply`'s classes (approve/plan.mjs). */
export const APPROVE_KINDS = new Set(['colour', 'shape', 'masks']);

/**
 * Every other POST: a decision on one entry, by its id.
 *   POST /__pxsig/approve {id, batch?, reason?, kind?}: the latest render becomes the baseline
 *   POST /__pxsig/reject {id, note?} · /__pxsig/unreview {id}: unreviewing an approval restores the
 *     old baseline; a reject's note (its reason) stays open past the check (serve/rejections.mjs)
 *   POST /__pxsig/mark-reviewed {id, sha256}: a passing unreviewed baseline, as it is
 *   POST /__pxsig/a11y-accept {id} · a11y-reject {id, note?} · a11y-unreview: the axe violations
 *   POST /__pxsig/a11y-unaccept {id, rule?}: a rule (or all) off the entry's accepted list
 * Any other name is 404 "unknown action", once the id is checked.
 * @param {RouteContext} cx
 */
export async function decide({ srv, res, action, body, S, auth }) {
  const { id } = body;
  if (typeof id !== 'string' || !/^[a-z0-9-]+--[a-z0-9-]+(__[a-z0-9-]+)?(@[a-z0-9-]+)?$/.test(id))
    return json(res, 400, { error: 'bad id' });
  /**
   * @param {unknown} v
   * @param {number} max
   */
  const s = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined);
  // An approval's kind is the one `pxsig approve apply` classified (approve/plan.mjs), or none:
  // never one of pxsig's own (`record-repair`, `environment`), which change how the line counts.
  const kind = action === 'approve' ? (body.kind ?? undefined) : undefined;
  if (kind !== undefined && !APPROVE_KINDS.has(/** @type {string} */ (kind)))
    return json(res, 400, { error: `kind is ${[...APPROVE_KINDS].join(', ')} or none` });
  // A rule given is one rule: one that is not a rule id refuses, never "every rule".
  const given = action === 'a11y-unaccept' && body.rule != null;
  const rule = given ? s(body.rule, 80)?.replace(/[^\w-]/g, '') : undefined;
  if (given && !rule) return json(res, 400, { error: 'bad rule' });
  const meta = {
    // pxsig's own batch name (`pxsig approve apply` sends one per plan), else the server's.
    batch: ownBatch(body.batch) ?? undefined,
    via: auth.via,
    reason: s(body.reason, 500),
    kind: /** @type {string | undefined} */ (kind),
    rule,
    // Cut to one line of 280 characters where it is stored (lib/rejections.mjs `sanitizeNote`).
    note: s(body.note, 4096),
    // Mark reviewed's, checked in serve/review.mjs `markReviewed`; 65 so a longer one fails.
    sha256: s(body.sha256, 65),
    notices: /** @type {string[]} */ ([]),
  };
  const entry = action.startsWith('a11y-')
    ? await a11yReview(srv, S, action, id, meta)
    : await review(srv, S, action, id, meta);
  // A reject's note not kept, an undo's list left (meta.notices): the answer says so.
  const said = meta.notices;
  json(res, 200, { ok: true, project: S.name, id, entry, ...(said[0] ? { notice: said[0] } : {}) });
}
