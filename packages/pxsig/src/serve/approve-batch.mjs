/**
 * serve/approve-batch.mjs — approvals of several entries in one batch, each through serve/review.mjs
 * `decideInLock`: approving a whole story at once (`approvals.byStory`).
 */
import { newBatch } from '../lib/approvals.mjs';
import { BY_STORY_OFF, byStory, storySkip } from '../lib/approvals/story.mjs';
import { readJson } from '../lib/files.mjs';
import { httpError } from './http.mjs';
import { needLock } from './projects.mjs';
import { decideInLock } from './review.mjs';
import { serialise } from './serialise.mjs';
/** @import { CheckReport, DecisionMeta, ReviewFile } from '../types/t5.js' */
/** @import { ServeContext } from '../types/serve.js' */
/** @import { ProjectState } from './projects.mjs' */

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
      await decideInLock(srv, S, 'approve', e.id, { ...meta, batch });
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
