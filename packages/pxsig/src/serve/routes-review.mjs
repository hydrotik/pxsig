/**
 * serve/routes-review.mjs — the review routes of `/__pxsig/<action>` (serve/routes.mjs walks them):
 * `a11y-prune`, `approve-story`, `approve-group`, `reject-group` and `decide`, the decision on one
 * entry by its id. Decisions (approve, approve-story, approve-group, reject-group, reject,
 * mark-reviewed, unreview, a11y-*, rejection-dismiss, record-repair)
 * need the dashboard link's cookie or the CLI's token (serve/routes.mjs, lib/guard.mjs).
 */
import { ownBatch } from '../lib/approvals.mjs';
import { isEntryId, isStoryId } from '../lib/entry-id.mjs';
import { a11yPrune, a11yReview } from './a11y.mjs';
import { approveGroup, approveStory, rejectGroup } from './approve-batch.mjs';
import { json } from './http.mjs';
import { review } from './review.mjs';
/** @import { Route, RouteContext } from '../types/serve.js' */

/**
 * A string from the body, cut to `max` characters; anything else is undefined.
 * @param {unknown} v
 * @param {number} max
 */
const cut = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined);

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
  // POST /__pxsig/approve-story {story, suite?, reason?}: every entry of a story that waits, one batch
  [
    'approve-story',
    {
      methods: 'POST',
      stage: 'authorized',
      project: 'body',
      suites: true,
      async run({ srv, res, body, S, auth }) {
        const { story } = body;
        if (!isStoryId(story)) return json(res, 400, { error: 'bad story' });
        // `via` is how the decision reached the server (the token it carried), never the body's word.
        return json(res, 200, {
          ok: true,
          project: S.name,
          ...(await approveStory(srv, S, story, { via: auth.via, reason: cut(body.reason, 500) })),
        });
      },
    },
  ],
  // POST /__pxsig/approve-group {suite, group, viewed?, generatedAt?, reason?}: a width group's
  // waiting widths, one batch, a line per width (serve/approve-batch.mjs). `viewed` travels only in
  // this request, so it needs what the approval needs: the dashboard link or the CLI's token.
  [
    'approve-group',
    {
      methods: 'POST',
      stage: 'authorized',
      project: 'body',
      suites: true,
      run: async ({ srv, res, body, S, auth }) =>
        json(res, 200, {
          ok: true,
          project: S.name,
          ...(await approveGroup(
            srv,
            S,
            { group: body.group, viewed: body.viewed, generatedAt: body.generatedAt },
            { via: auth.via, reason: cut(body.reason, 500) }
          )),
        }),
    },
  ],
  // POST /__pxsig/reject-group {suite, group, note?}: every changed width rejected with one note
  [
    'reject-group',
    {
      methods: 'POST',
      stage: 'authorized',
      project: 'body',
      suites: true,
      async run({ srv, res, body, S, auth }) {
        /** @type {string[]} */
        const notices = [];
        const out = await rejectGroup(srv, S, body.group, {
          via: auth.via,
          // Cut to one line of 280 characters where it is stored (lib/rejections.mjs `sanitizeNote`).
          note: cut(body.note, 4096),
          notices,
        });
        return json(res, 200, {
          ok: true,
          project: S.name,
          ...out,
          ...(notices[0] ? { notice: notices[0] } : {}),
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
 * Only a name in DECISIONS reaches it (serve/routes.mjs `dispatch`); one it has no branch for is
 * 404 "unknown action", once the id is checked.
 * @param {RouteContext} cx
 */
export async function decide({ srv, res, action, body, S, auth }) {
  const { id } = body;
  if (!isEntryId(id)) return json(res, 400, { error: 'bad id' });
  // An approval's kind is the one `pxsig approve apply` classified (approve/plan.mjs), or none:
  // never one of pxsig's own (`record-repair`, `environment`), which change how the line counts.
  const kind = action === 'approve' ? (body.kind ?? undefined) : undefined;
  if (kind !== undefined && !APPROVE_KINDS.has(/** @type {string} */ (kind)))
    return json(res, 400, { error: `kind is ${[...APPROVE_KINDS].join(', ')} or none` });
  // A rule given is one rule: one that is not a rule id refuses, never "every rule".
  const given = action === 'a11y-unaccept' && body.rule != null;
  const rule = given ? cut(body.rule, 80)?.replace(/[^\w-]/g, '') : undefined;
  if (given && !rule) return json(res, 400, { error: 'bad rule' });
  const meta = {
    // pxsig's own batch name (`pxsig approve apply` sends one per plan), else the server's.
    batch: ownBatch(body.batch) ?? undefined,
    via: auth.via,
    reason: cut(body.reason, 500),
    kind: /** @type {string | undefined} */ (kind),
    rule,
    // Cut to one line of 280 characters where it is stored (lib/rejections.mjs `sanitizeNote`).
    note: cut(body.note, 4096),
    // Mark reviewed's, checked in serve/review.mjs `markReviewed`; 65 so a longer one fails.
    sha256: cut(body.sha256, 65),
    notices: /** @type {string[]} */ ([]),
  };
  const entry = action.startsWith('a11y-')
    ? await a11yReview(srv, S, action, id, meta)
    : await review(srv, S, action, id, meta);
  // A reject's note not kept, an undo's list left (meta.notices): the answer says so.
  const said = meta.notices;
  json(res, 200, { ok: true, project: S.name, id, entry, ...(said[0] ? { notice: said[0] } : {}) });
}
