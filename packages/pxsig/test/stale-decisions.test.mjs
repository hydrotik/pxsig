// test-layer: process — the integrity ledger (reconcile) runs git, and it and the dashboard's data (buildData) ask the engine binary for its --version when one is found
/**
 * stale-decisions.test.mjs — a review decision counts only for what it decided: on every report,
 * the row (and render) it was made on, a row checked no later than the decision, or a later check
 * that kept it (lib/kept-decisions.mjs `holdsIn`).
 * A check report brought in from elsewhere (CI's, copied into the store) after baselines were taken
 * from another branch replaces the row without the check that drops such a decision here. Every
 * reader of review.json then reads the entry as its new verdict: the addon's statuses and the
 * status answer's `review` (serve/routes.mjs), the integrity ledger, the dashboard's data
 * (report.mjs), and the list `pxsig approve plan` classifies from (tools/context.mjs).
 *
 *   node --test packages/pxsig/test/stale-decisions.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { reconcile } from '../src/lib/integrity/reconcile.mjs';
import { openProject } from '../src/lib/workspace.mjs';
import { buildData } from '../src/report.mjs';
import * as routes from '../src/serve/routes.mjs';
import { tools } from '../src/tools/index.mjs';
import { fixture } from './fixture.mjs';

const decidedAt = '2026-12-16T22:24:05.561Z';
const checkedBefore = '2026-12-16T20:00:00.000Z';
const checkedSince = '2026-12-20T09:00:00.000Z';

/** A person's approval as the server records it: `after`, the baseline it wrote. */
const approval = {
  state: 'approved',
  at: decidedAt,
  sha256: 'e'.repeat(64),
  grid: 64,
  detail: true,
  batch: '2026-12-16T22-24-05-564Z-dashboard',
  ref: 'd_x',
  after: 'a'.repeat(64),
};

/**
 * A changed row, checked since the decisions against main's baseline, with a new render.
 * @param {string} id
 * @param {Record<string, unknown>} [extra]
 */
const changedRow = (id, extra = {}) => ({
  id,
  story: id,
  mode: 'dark',
  pass: false,
  changed: true,
  renderSha256: 'd'.repeat(64),
  baselineSha256: 'b'.repeat(64),
  checkedAt: checkedSince,
  reasons: ['changed cells'],
  ...extra,
});

/**
 * A fixture project whose review.json holds an approval, a rejection and a review made on
 * 2026-12-16, and whose check.json is a check brought in since.
 * @param {import('node:test').TestContext} t
 */
function broughtIn(t) {
  const f = fixture({ withSigs: false, t });
  const ids = [f.ids.ok, f.ids.changed, f.ids.drift];
  const [approved, rejected, reviewed] = ids;
  const reports = join(f.px, 'reports');
  writeFileSync(
    join(reports, 'check.json'),
    JSON.stringify({ generatedAt: checkedSince, rows: ids.map((id) => changedRow(id)) })
  );
  writeFileSync(
    join(reports, 'review.json'),
    JSON.stringify({
      [approved]: approval,
      [rejected]: { state: 'rejected', at: decidedAt, via: 'dashboard', ref: 'd_y' },
      [reviewed]: { state: 'reviewed', at: decidedAt, batch: 'b', after: 'a'.repeat(64) },
    })
  );
  const S = {
    name: 'fixture',
    checkPath: join(reports, 'check.json'),
    reviewPath: join(reports, 'review.json'),
  };
  return { f, S, ids };
}

/**
 * The status answer's `review` for one project. Before `reviewNow`, the route sent review.json as
 * it was on disk.
 * @param {{ checkPath: string, reviewPath: string }} S
 */
const statusReview = (S) =>
  'reviewNow' in routes
    ? /** @type {(s: typeof S) => Record<string, { state?: string }>} */ (routes.reviewNow)(S)
    : JSON.parse(readFileSync(S.reviewPath, 'utf8'));

/** @param {{ name: string }} S */
const server = (S) => /** @type {any} */ ({ states: new Map([[S.name, S]]) });

test('a decision older than a check brought in hides nothing: status, ledger, data, list', async (t) => {
  const { f, S, ids } = broughtIn(t);

  // The addon's sidebar, and the status answer's `review`.
  const out = routes.statuses(server(S));
  for (const id of ids) assert.equal(out[id].entries[0].state, 'changed', `${id}: status`);
  assert.deepEqual(statusReview(S), {}, 'the status answer names no decision');

  // The integrity ledger: the entries are changed, no decision on them.
  const ledger = await reconcile(f.ctx, { index: f.index, affected: f.affected, offline: true });
  for (const id of ids) {
    const e = ledger.entries.find((x) => x.id === id);
    assert.equal(e?.review, null, `${id}: the ledger names no decision`);
    assert.ok(
      e?.issues.some((i) => i.code === 'changed'),
      `${id}: changed in the ledger`
    );
  }

  // The dashboard's data: nothing hides the entries from review.
  const P = openProject({ cwd: f.repo, env: { ...f.env, PXSIG_WORKSPACE: '' } });
  assert.deepEqual(buildData(P).review, {}, 'the dashboard lists them to review');

  // The list `pxsig approve plan` classifies: changed, so approvable.
  const before = process.env.PXSIG_WORKSPACE;
  process.env.PXSIG_WORKSPACE = f.repo;
  try {
    const list =
      /** @type {{ run: (a: object) => Promise<{ entries: { id: string, state: string }[] }> }} */ (
        tools.find((x) => x.name === 'pxsig_list')
      );
    const { entries } = await list.run({ state: 'all', limit: 1000 });
    const states = Object.fromEntries(entries.map((e) => [e.id, e.state]));
    for (const id of ids) assert.equal(states[id], 'changed', `${id}: list`);
  } finally {
    if (before === undefined) delete process.env.PXSIG_WORKSPACE;
    else process.env.PXSIG_WORKSPACE = before;
  }
});

test('a decision on the row it was made on still reads as decided', (t) => {
  const { S, ids } = broughtIn(t);
  const [approved, rejected, reviewed] = ids;
  writeFileSync(
    S.checkPath,
    JSON.stringify({
      rows: [
        changedRow(approved, {
          checkedAt: checkedBefore,
          approved: { at: decidedAt, batch: approval.batch },
        }),
        changedRow(rejected, { checkedAt: checkedBefore }),
        // A later check that compared the reviewed bytes and passed at the first try keeps it.
        changedRow(reviewed, { pass: true, changed: false, baselineSha256: 'a'.repeat(64) }),
      ],
    })
  );
  const out = routes.statuses(server(S));
  assert.equal(out[approved].entries[0].state, 'approved');
  assert.equal(out[rejected].entries[0].state, 'rejected');
  assert.equal(out[reviewed].entries[0].state, 'pass', 'a review reads as its check');
  assert.deepEqual(Object.keys(statusReview(S)).sort(), [...ids].sort());
});

test("a width suite's entry is judged by its suite's report, not held for want of a row", (t) => {
  const { f, S, ids } = broughtIn(t);
  const reports = join(f.px, 'reports');
  // A width entry is in its suite's report only; a project entry's decision is judged as before.
  const width = `${ids[0]}-480`;
  const review = JSON.parse(readFileSync(S.reviewPath, 'utf8'));
  writeFileSync(S.reviewPath, JSON.stringify({ ...review, [width]: approval }));
  writeFileSync(
    join(reports, 'check-responsive.json'),
    JSON.stringify({ generatedAt: checkedSince, rows: [changedRow(width)] })
  );
  assert.equal(width in statusReview(S), false, 'the status answer names no decision');
  const P = openProject({ cwd: f.repo, env: { ...f.env, PXSIG_WORKSPACE: '' } });
  assert.equal(width in buildData(P).review, false, 'the dashboard lists it to review');
  // The suite's row made before the decision: it still holds.
  writeFileSync(
    join(reports, 'check-responsive.json'),
    JSON.stringify({ rows: [changedRow(width, { checkedAt: checkedBefore })] })
  );
  assert.equal(width in statusReview(S), true, 'its own row');
  assert.equal(width in buildData(P).review, true, 'its own row');
});

test("a decision made in a mode suite is judged on the suite's row, not the project's", (t) => {
  const { f, S, ids } = broughtIn(t);
  const reports = join(f.px, 'reports');
  // A mode suite's entry is the project's too (serve/suites.mjs): the project's row is of render
  // `a`, checked at 10:00; the suite's of render `b`, at 10:05; the approval, at 10:06, on `b`.
  const [id] = ids;
  const row = (/** @type {string} */ at, /** @type {string} */ render) =>
    changedRow(id, { checkedAt: at, renderSha256: render, baselineSha256: 'o'.repeat(64) });
  writeFileSync(S.checkPath, JSON.stringify({ rows: [row('2026-12-20T10:00:00.000Z', 'a')] }));
  writeFileSync(
    join(reports, 'check-dark.json'),
    JSON.stringify({ rows: [row('2026-12-20T10:05:00.000Z', 'b')] })
  );
  const decision = {
    ...approval,
    at: '2026-12-20T10:06:00.000Z',
    render: 'b',
    baseline: 'o'.repeat(64),
    suite: 'dark',
  };
  writeFileSync(S.reviewPath, JSON.stringify({ [id]: decision }));
  assert.equal(statusReview(S)[id]?.state, 'approved', 'the status answer');
  const P = openProject({ cwd: f.repo, env: { ...f.env, PXSIG_WORKSPACE: '' } });
  const data = /** @type {Record<string, { state?: string }>} */ (buildData(P).review);
  assert.equal(data[id]?.state, 'approved', 'the dashboard');
  assert.equal(routes.statuses(server(S))[id].entries[0].state, 'approved', 'the sidebar');
});

test("a width entry's undated row in one suite report does not hide another's dated row", (t) => {
  const { f, S, ids } = broughtIn(t);
  const reports = join(f.px, 'reports');
  const width = `${ids[0]}-480`;
  writeFileSync(S.reviewPath, JSON.stringify({ [width]: approval }));
  // check/report.mjs writes a never-checked row with no check time; check-b.json's is dated.
  writeFileSync(
    join(reports, 'check-a.json'),
    JSON.stringify({ rows: [{ id: width, skipped: true, pass: true, inherited: false }] })
  );
  writeFileSync(join(reports, 'check-b.json'), JSON.stringify({ rows: [changedRow(width)] }));
  assert.equal(width in statusReview(S), false);
});

test("a decision on its own row holds when the report's clock runs ahead", (t) => {
  const { S, ids } = broughtIn(t);
  const [id, other] = ids;
  const bytes = 'o'.repeat(64);
  // CI's clock ahead: its row of the render decided on reads as checked after the decision.
  writeFileSync(
    S.checkPath,
    JSON.stringify({
      rows: [
        changedRow(id, { renderSha256: 'r'.repeat(64), baselineSha256: bytes }),
        // A row from pxsig before 0.7.8, checked since, records no baseline: it passed.
        changedRow(other, { pass: true, changed: false, baselineSha256: undefined }),
      ],
    })
  );
  writeFileSync(
    S.reviewPath,
    JSON.stringify({
      [id]: { ...approval, render: 'r'.repeat(64), baseline: bytes, suite: null },
      [other]: approval,
    })
  );
  assert.deepEqual(Object.keys(statusReview(S)).sort(), [id, other].sort());
});

test("a suite's decision goes when another report's row checked since does not keep it", (t) => {
  const { f, S, ids } = broughtIn(t);
  const reports = join(f.px, 'reports');
  const [id] = ids;
  const bytes = 'o'.repeat(64);
  // Approved in the mode suite `dark` on its row; then CI's check.json, copied in, has the same id
  // checked since, failing against other bytes (main's baseline).
  writeFileSync(
    join(reports, 'check-dark.json'),
    JSON.stringify({
      rows: [
        changedRow(id, {
          checkedAt: checkedBefore,
          renderSha256: 'b'.repeat(64),
          baselineSha256: bytes,
        }),
      ],
    })
  );
  writeFileSync(S.checkPath, JSON.stringify({ rows: [changedRow(id)] }));
  writeFileSync(
    S.reviewPath,
    JSON.stringify({
      [id]: { ...approval, render: 'b'.repeat(64), baseline: bytes, suite: 'dark' },
    })
  );
  assert.equal(id in statusReview(S), false, 'the status answer');
  assert.equal(routes.statuses(server(S))[id].entries[0].state, 'changed', 'the sidebar');
});

test('an earlier record goes when any report has a row checked since that does not keep it', (t) => {
  const { f, S, ids } = broughtIn(t);
  const reports = join(f.px, 'reports');
  const [id] = ids;
  // check-dark.json's row predates the record; CI's check.json row is checked since and fails.
  writeFileSync(
    join(reports, 'check-dark.json'),
    JSON.stringify({ rows: [changedRow(id, { checkedAt: '2026-12-01T00:00:00.000Z' })] })
  );
  writeFileSync(S.checkPath, JSON.stringify({ rows: [changedRow(id)] }));
  writeFileSync(S.reviewPath, JSON.stringify({ [id]: approval }));
  assert.equal(id in statusReview(S), false, 'the status answer');
  assert.equal(routes.statuses(server(S))[id].entries[0].state, 'changed', 'the sidebar');
});

test('an accessibility decision older than a check brought in hides nothing: data, a11y tool', async (t) => {
  const f = fixture({ withSigs: false, t });
  const [accepted, rejected] = [f.ids.ok, f.ids.changed];
  const reports = join(f.px, 'reports');
  // CI's report: a violation off the accepted list on one entry, the same render on neither.
  const violations = (/** @type {string[]} */ ids) => ({
    a11y: {
      violations: ids.map((id) => ({ id, impact: 'serious', help: '', nodes: 1, targets: [] })),
      new: 1,
    },
  });
  writeFileSync(
    join(reports, 'check.json'),
    JSON.stringify({
      generatedAt: checkedSince,
      rows: [
        changedRow(accepted, violations(['label', 'region'])),
        changedRow(rejected, violations(['region'])),
      ],
    })
  );
  const P = openProject({ cwd: f.repo, env: { ...f.env, PXSIG_WORKSPACE: '' } });
  writeFileSync(P.store.a11y, JSON.stringify({ [accepted]: ['label'] }));
  writeFileSync(
    join(reports, 'a11y-review.json'),
    JSON.stringify({
      [accepted]: { state: 'accepted', at: decidedAt, before: null, after: ['label'] },
      [rejected]: { state: 'rejected', at: decidedAt, via: 'dashboard', ref: 'd_z' },
    })
  );

  assert.deepEqual(buildData(P).a11yReview, {}, 'the dashboard lists them to review');

  const before = process.env.PXSIG_WORKSPACE;
  process.env.PXSIG_WORKSPACE = f.repo;
  try {
    const a11y =
      /** @type {{ run: (a: object) => Promise<{ list: { id: string, decision: string | null }[] }> }} */ (
        tools.find((x) => x.name === 'pxsig_a11y')
      );
    const { list } = await a11y.run({ limit: 1000 });
    for (const e of list) assert.equal(e.decision, null, `${e.id}: no decision`);
    assert.equal(list.length, 2);
  } finally {
    if (before === undefined) delete process.env.PXSIG_WORKSPACE;
    else process.env.PXSIG_WORKSPACE = before;
  }
});
