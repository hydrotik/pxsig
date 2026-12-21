/**
 * serve/approve-batch.mjs — decisions on several entries at once, each through serve/review.mjs
 * `decideInLock`, so each passes every guard a decision on it alone passes: approving a whole
 * story (`approvals.byStory`), and approving or rejecting a width group (a width suite's entries
 * that differ only in width: docs/server.md, "Width groups").
 */
import { newBatch } from '../lib/approvals.mjs';
import { BY_STORY_OFF, byStory, storySkip } from '../lib/approvals/story.mjs';
import { isEntryId } from '../lib/entry-id.mjs';
import { readJson } from '../lib/files.mjs';
import { readCurrentReview } from '../lib/kept-decisions.mjs';
import { suiteWidths } from '../lib/responsive.mjs';
import { httpError } from './http.mjs';
import { needLock } from './projects.mjs';
import { decideInLock } from './review.mjs';
import { serialise } from './serialise.mjs';
import { renderVsRow } from './suites.mjs';
/** @import { CheckReport, DecisionMeta, ReviewFile } from '../types/t5.js' */
/** @import { CheckRow, ManifestEntry } from '../types.js' */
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
  // Its current decisions (lib/kept-decisions.mjs): one its row no longer bears out skips nothing.
  const rv = readCurrentReview(S.P.store.reports, { suite: S.suite ?? null, rows: rows.values() });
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

/**
 * A width group's members: the entries of the width suite `S` that belong to `group`, in the
 * suite's configured width order, then any other width (a story's own `widths`,
 * docs/configuration.md "Widths per story") ascending. An entry belongs when its `group` key names
 * the group or its id is `<group>-<digits>`; either way its id must be exactly the one its own
 * `group` and `width` keys make (lib/entry-id.mjs `widthEntryId`, as lib/manifest.mjs writes it),
 * with a whole-number `width`, or the manifest is not trusted and nothing is decided (409). Only a
 * width suite has groups (400), and a group with no member in its manifest is 404.
 * @param {ProjectState} S a suite's state (serve/suites.mjs `forRequest`)
 * @param {unknown} group `<story>[__<state>]@<mode>`
 * @returns {{ e: ManifestEntry, width: number }[]}
 */
export function groupMembers(S, group) {
  const widths = S.suite ? suiteWidths(S.P.config, S.suite) : null;
  if (!widths)
    throw httpError(
      400,
      S.suite
        ? `suite ${S.suite} has no widths: width groups are in a width suite`
        : 'width groups are in a width suite: name it with `suite`'
    );
  if (!isEntryId(group) || !group.includes('@')) throw httpError(400, 'bad group');
  /** @type {{ e: ManifestEntry, width: number }[]} */
  const members = [];
  for (const e of S.manifest.stories) {
    const own = /** @type {{ group?: unknown, width?: unknown }} */ (e);
    const shaped = e.id.startsWith(`${group}-`) && /^\d+$/.test(e.id.slice(group.length + 1));
    if (own.group !== group && !shaped) continue;
    if (
      own.group !== group ||
      !Number.isInteger(own.width) ||
      e.id !== `${group}-${String(own.width)}`
    )
      throw httpError(
        409,
        `${e.id}: its manifest entry does not name group ${group} at its width; build the suite's manifest again`
      );
    members.push({ e, width: /** @type {number} */ (own.width) });
  }
  if (!members.length) throw httpError(404, `unknown group ${group} in suite ${S.suite}`);
  /** @param {number} w */
  const rank = (w) => (widths.includes(w) ? widths.indexOf(w) : widths.length + w);
  return members.sort((x, y) => rank(x.width) - rank(y.width));
}

/**
 * Whether a member's last check left something to decide: a row that is changed, new or an error
 * (docs/server.md, "Width groups").
 * @param {CheckRow | undefined} r
 */
const changedRow = (r) => !!r && !r.skipped && (!!r.new || !r.pass);

/**
 * The widths the dashboard says were viewed: absent, none; else a list of the group's widths (400
 * otherwise).
 * @param {unknown} viewed
 * @param {{ width: number }[]} members
 * @returns {Set<number>}
 */
function viewedWidths(viewed, members) {
  if (viewed == null) return new Set();
  const widths = new Set(members.map((m) => m.width));
  if (
    !Array.isArray(viewed) ||
    viewed.length > 64 ||
    !viewed.every(
      (/** @type {unknown} */ w) => typeof w === 'number' && Number.isInteger(w) && widths.has(w)
    )
  )
    throw httpError(400, `bad viewed: a list of the group's widths (${[...widths].join(', ')})`);
  return new Set(/** @type {number[]} */ (viewed));
}

/**
 * Approve a width group (R4: the widths of one capture are one decision, an exception to "one
 * entry, one decision" the owner made): every member that waits, in one batch, each logged on a
 * line of its own with `group` and `viewed`. A member is left out, with why, where Approve story
 * leaves it out (passes, not checked, rejected, already approved, did not render, masks changed or
 * blocked: lib/approvals/story.mjs `storySkip`), where its render on disk is not the one its row is
 * about, and wherever approving it alone would be refused (serve/review.mjs). With
 * `responsive.reviewEveryWidth: true` the request names the check it was shown (`generatedAt`) and
 * every changed width in `viewed`, or nothing is approved (409). `pxsig approve undo <batch>` undoes
 * the group; the dashboard's undo, one width.
 * @param {ServeContext} srv
 * @param {ProjectState} S a width suite's state
 * @param {{ group: unknown, viewed?: unknown, generatedAt?: unknown }} req
 * @param {DecisionMeta} [meta]
 */
export const approveGroup = (srv, S, req, meta = {}) =>
  serialise(S.reviewPath, () => approveMembers(srv, S, req, meta));

/**
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {{ group: unknown, viewed?: unknown, generatedAt?: unknown }} req
 * @param {DecisionMeta} meta
 */
async function approveMembers(srv, S, { group, viewed, generatedAt }, meta) {
  needLock(srv, S);
  if (!S.running) S.reload();
  const members = groupMembers(S, group);
  const g = /** @type {string} */ (group);
  const seen = viewedWidths(viewed, members);
  if (generatedAt != null && typeof generatedAt !== 'string')
    throw httpError(400, 'bad generatedAt');
  const report = /** @type {CheckReport} */ (readJson(S.checkPath, { rows: [] }));
  if (generatedAt != null && generatedAt !== report.generatedAt)
    throw httpError(409, `${g} was checked again since it was shown; look at it again`);
  const rows = new Map(report.rows.map((r) => [r.id, r]));
  if (S.P.config.responsive?.reviewEveryWidth === true) {
    if (generatedAt == null)
      throw httpError(
        400,
        '`responsive.reviewEveryWidth` is on: send the `generatedAt` of the check that was shown'
      );
    const missing = members
      .filter((m) => changedRow(rows.get(m.e.id)) && !seen.has(m.width))
      .map((m) => m.width);
    if (missing.length)
      throw httpError(
        409,
        `${g}: view every changed width before approving the group (not viewed: ${missing.join(', ')})`
      );
  }
  // Its current decisions (lib/kept-decisions.mjs): one its row no longer bears out skips nothing.
  const rv = readCurrentReview(S.P.store.reports, { suite: S.suite ?? null, rows: rows.values() });
  const batch = newBatch(meta.via ?? 'dashboard');
  /** @type {string[]} */
  const approved = [];
  /** @type {{ id: string, width: number, why: string }[]} */
  const skipped = [];
  for (const { e, width } of members) {
    const render = renderVsRow(S, e.id);
    const why =
      storySkip(rv[e.id]?.state, rows.get(e.id)) ??
      (render === 'ok'
        ? null
        : render === 'no-render'
          ? 'no latest render: run a check'
          : 'its render on disk is not the one its last check is about: re-check it');
    if (why) {
      skipped.push({ id: e.id, width, why });
      continue;
    }
    try {
      await decideInLock(srv, S, 'approve', e.id, {
        ...meta,
        batch,
        group: g,
        viewed: seen.has(width),
      });
      approved.push(e.id);
    } catch (err) {
      // review throws Errors (httpError, or the engine's).
      skipped.push({ id: e.id, width, why: /** @type {Error} */ (err).message });
    }
  }
  console.log(
    `[serve] ${S.name}: approve group ${g} (suite ${S.suite}): ${approved.length} approved, ${skipped.length} left (batch ${batch})`
  );
  return { suite: S.suite, group: g, batch, approved, skipped };
}

/**
 * Reject a width group with one note: every member whose last check left something to decide is
 * marked rejected with the same note, each its own rejection, as a reject of it alone would mark it
 * (serve/review.mjs). An approved member is left out (undo it, or reject it alone), as is any member
 * a reject of it alone would refuse.
 * @param {ServeContext} srv
 * @param {ProjectState} S a width suite's state
 * @param {unknown} group
 * @param {DecisionMeta} [meta]
 */
export const rejectGroup = (srv, S, group, meta = {}) =>
  serialise(S.reviewPath, async () => {
    needLock(srv, S);
    if (!S.running) S.reload();
    const members = groupMembers(S, group);
    const rows = new Map(
      /** @type {CheckReport} */ (readJson(S.checkPath, { rows: [] })).rows.map((r) => [r.id, r])
    );
    // Its current decisions (lib/kept-decisions.mjs): one its row no longer bears out skips nothing.
    const rv = readCurrentReview(S.P.store.reports, {
      suite: S.suite ?? null,
      rows: rows.values(),
    });
    /** @type {string[]} */
    const rejected = [];
    /** @type {{ id: string, width: number, why: string }[]} */
    const skipped = [];
    for (const { e, width } of members) {
      const r = rows.get(e.id);
      const why =
        !r || r.skipped
          ? 'not checked yet'
          : !changedRow(r)
            ? 'passes: nothing to reject'
            : rv[e.id]?.state === 'approved'
              ? 'approved: undo it, or reject it alone'
              : null;
      if (why) {
        skipped.push({ id: e.id, width, why });
        continue;
      }
      try {
        await decideInLock(srv, S, 'reject', e.id, meta);
        rejected.push(e.id);
      } catch (err) {
        skipped.push({ id: e.id, width, why: /** @type {Error} */ (err).message });
      }
    }
    console.log(
      `[serve] ${S.name}: reject group ${String(group)} (suite ${S.suite}): ${rejected.length} rejected, ${skipped.length} left`
    );
    return { suite: S.suite, group: /** @type {string} */ (group), rejected, skipped };
  });
