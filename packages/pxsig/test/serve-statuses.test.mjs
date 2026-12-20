/**
 * The addon's sidebar statuses (serve/routes.mjs `statuses`): each check row's state and each
 * story's worst state. A NEW row is `new`, not `changed`, and a failing row whose masks block
 * approval is marked `blocked` (its state stays a verdict state, spec.md "Verdicts").
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { statuses } from '../src/serve/routes.mjs';

const dir = mkdtempSync(join(tmpdir(), 'pxsig-statuses-'));
after(() => rmSync(dir, { recursive: true, force: true }));

/**
 * A server context with one project whose check.json holds `rows` and review.json `review`.
 * @param {Record<string, unknown>[]} rows
 * @param {Record<string, { state: string, at?: string }>} [review]
 */
function srv(rows, review = {}) {
  const checkPath = join(dir, 'check.json');
  const reviewPath = join(dir, 'review.json');
  writeFileSync(checkPath, JSON.stringify({ rows }));
  writeFileSync(reviewPath, JSON.stringify(review));
  const states = new Map([['ui', { name: 'ui', checkPath, reviewPath }]]);
  return /** @type {any} */ ({ states });
}
/** @type {(story: string, mode: string, extra: Record<string, unknown>) => Record<string, unknown>} */
const row = (story, mode, extra) => ({ id: `${story}@${mode}`, story, mode, ...extra });
/** When the decisions below were made: after their rows were checked. */
const at = '2026-12-02T00:00:00.000Z';

test('NEW rows are new, failing rows changed; masks that block approval mark the row blocked', () => {
  const out = statuses(
    srv([
      row('a', 'light', { pass: false, new: true }),
      row('b', 'light', { pass: false, masksBlocked: { coverage: 0.6 } }),
      row('c', 'light', { pass: false }),
      row('d', 'light', { pass: true, masksBlocked: { coverage: 0.6 } }),
    ])
  );
  const states = Object.fromEntries(
    Object.entries(out).map(([id, s]) => [
      id,
      [s.status, s.blocked ?? false, s.entries[0].blocked ?? false],
    ])
  );
  assert.deepEqual(states, {
    a: ['new', false, false],
    b: ['changed', true, true],
    c: ['changed', false, false],
    d: ['pass', false, false],
  });
});

test("a story's status is its worst entry; blocked when any entry is", () => {
  const out = statuses(
    srv([
      row('a', 'light', { pass: true }),
      row('a', 'dark', { pass: false, new: true }),
      row('b', 'light', { pass: false }),
      row('b', 'dark', { pass: false, masksBlocked: { coverage: 0.6 } }),
      row('c', 'light', { pass: false, error: 'render failed', new: true }),
    ])
  );
  assert.equal(out.a.status, 'new');
  assert.equal(out.b.status, 'changed');
  assert.equal(out.b.blocked, true);
  assert.equal(out.c.status, 'error');
});

test('a blocked changed entry makes the story changed, whatever comes first', () => {
  const out = statuses(
    srv([
      row('a', 'light', { pass: false, new: true }),
      row('a', 'dark', { pass: false, masksBlocked: { coverage: 0.6 } }),
      row('b', 'light', { pass: false, masksBlocked: { coverage: 0.6 } }),
      row('b', 'dark', { pass: false, new: true }),
    ])
  );
  for (const story of ['a', 'b']) {
    assert.equal(out[story].status, 'changed', story);
    assert.equal(out[story].blocked, true, story);
  }
});

test("a story's status is its worst entry whatever the order: error, rejected, changed, new", () => {
  const kinds = {
    new: { pass: false, new: true },
    changed: { pass: false },
    blocked: { pass: false, masksBlocked: { coverage: 0.6 } },
    rejected: { pass: false },
    error: { pass: false, error: 'render failed' },
  };
  /** @type {[keyof typeof kinds, keyof typeof kinds, string, boolean][]} */
  const cases = [
    ['new', 'rejected', 'rejected', false],
    ['changed', 'rejected', 'rejected', false],
    ['new', 'changed', 'changed', false],
    ['blocked', 'rejected', 'rejected', true],
    ['rejected', 'error', 'error', false],
    ['blocked', 'error', 'error', true],
  ];
  for (const [x, y, status, blocked] of cases)
    for (const [a, b] of [
      [x, y],
      [y, x],
    ]) {
      const rows = [row('s', 'light', kinds[a]), row('s', 'dark', kinds[b])];
      const review = Object.fromEntries(
        rows
          .filter((_, i) => [a, b][i] === 'rejected')
          .map((r) => [/** @type {string} */ (r.id), { state: 'rejected' }])
      );
      const out = statuses(srv(rows, review));
      assert.equal(out.s.status, status, `${a} then ${b}`);
      assert.equal(out.s.blocked ?? false, blocked, `${a} then ${b}`);
    }
});

test('a row the last check left out reads skipped; a story with no checked entry is skipped, not pass', () => {
  const left = { checkedAt: '2026-12-01T00:00:00.000Z', skipped: true, inherited: true };
  const out = statuses(
    srv([
      row('changed', 'light', { ...left, pass: false, metrics: { ssim: 0.9 } }),
      row('approved', 'light', {
        ...left,
        pass: false,
        approved: { at: '2026-12-01T00:00:00.000Z', batch: 'b' },
      }),
      row('new', 'light', { ...left, pass: false, new: true }),
      row('never', 'light', { skipped: true, pass: true, metrics: null, inherited: false }),
      row('mixed', 'light', { ...left, pass: false, metrics: { ssim: 0.9 } }),
      row('mixed', 'dark', { pass: true, metrics: { ssim: 1 } }),
    ])
  );
  const got = Object.fromEntries(
    Object.entries(out).map(([id, s]) => [id, [s.status, ...s.entries.map((e) => e.state)]])
  );
  assert.deepEqual(got, {
    changed: ['skipped', 'skipped'],
    approved: ['skipped', 'skipped'],
    new: ['skipped', 'skipped'],
    never: ['skipped', 'skipped'],
    mixed: ['pass', 'skipped', 'pass'],
  });
});

test('a carried row with a review decision reads the decision', () => {
  const left = { checkedAt: '2026-12-01T00:00:00.000Z', skipped: true, inherited: true };
  const out = statuses(
    srv(
      [
        row('ok', 'light', { ...left, pass: false, metrics: { ssim: 0.9 } }),
        row('no', 'light', { ...left, pass: false, metrics: { ssim: 0.9 } }),
        row('no', 'dark', { ...left, pass: true, metrics: { ssim: 1 } }),
      ],
      // Decided after the check that left the rows (lib/kept-decisions.mjs `holdsIn`).
      { 'ok@light': { state: 'approved', at }, 'no@light': { state: 'rejected', at } }
    )
  );
  assert.deepEqual(Object.fromEntries(Object.entries(out).map(([id, s]) => [id, s.status])), {
    ok: 'approved',
    no: 'rejected',
  });
});

test('an entry marked reviewed reads as its check, pass when carried', () => {
  const left = { checkedAt: '2026-12-01T00:00:00.000Z', skipped: true, inherited: true };
  const out = statuses(
    srv(
      [
        row('now', 'light', { pass: true, metrics: { ssim: 1 } }),
        row('kept', 'light', { ...left, pass: true, metrics: { ssim: 1 } }),
      ],
      { 'now@light': { state: 'reviewed', at }, 'kept@light': { state: 'reviewed', at } }
    )
  );
  assert.deepEqual(Object.fromEntries(Object.entries(out).map(([id, s]) => [id, s.status])), {
    now: 'pass',
    kept: 'pass',
  });
});
