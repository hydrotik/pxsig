/**
 * review-undo.test.mjs — `pxsig approve undo <batch>` of a review ("Mark reviewed"): the review wrote
 * no baseline, so lib/approvals/undo.mjs lists it under `unmarked`, restores nothing and writes no
 * file; the undo line approve/log.mjs then logs (`kind: review`, `from: none`) voids the review.
 * And the re-check of what an undo restored: a re-check that fails is said, never reported as run.
 *
 *   node --test packages/pxsig/test/review-undo.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { recheckRestored } from '../src/approve/log.mjs';
import { readLog, record, sha256File, undo } from '../src/lib/approvals.mjs';
import { reviewState } from '../src/lib/integrity/unreviewed.mjs';
import { openProject } from '../src/lib/workspace.mjs';
import { fixture, tempDir } from './fixture.mjs';
/** @import { Manifest } from '../src/types.js' */

test('undoing a review batch restores nothing and voids the review', (t) => {
  // gitHead given: record() then runs no `git`, so the test starts no process.
  const f = fixture({ withSigs: false, t });
  const P = openProject({ cwd: f.repo });
  /** @type {Manifest} */
  const manifest = JSON.parse(readFileSync(P.manifestPath(), 'utf8'));
  const id = f.ids.ok;
  const entry = /** @type {Manifest['stories'][number]} */ (
    manifest.stories.find((e) => e.id === id)
  );
  const hash = String(sha256File(f.sig(id)));
  const bytes = readFileSync(f.sig(id));
  const batch = '2026-12-06T00-00-00-000Z-dashboard';
  record(P, entry, { batch, via: 'dashboard', kind: 'review', before: hash, gitHead: 'abc1234' });
  assert.equal(
    reviewState(
      readLog(P).filter((l) => l.id === id),
      hash
    ).reviewed,
    true
  );

  const res = undo(P, manifest, batch);
  assert.deepEqual(res.restored, []);
  assert.deepEqual(res.removed, []);
  assert.deepEqual(res.refused, []);
  assert.deepEqual(res.unmarked, [id]);
  assert.deepEqual(readFileSync(f.sig(id)), bytes, 'no baseline is written');

  // The line `pxsig approve undo` logs for it (approve/log.mjs).
  record(P, entry, {
    batch: `${batch}-undo`,
    via: 'undo',
    kind: 'review',
    undo: { in: 'terminal', from: 'none' },
    before: hash,
    gitHead: 'abc1234',
  });
  const lines = readLog(P).filter((l) => l.id === id);
  assert.equal(reviewState(lines, hash).reviewed, false);
  assert.equal(lines.at(-1)?.kind, 'review');
});

test("an undo's re-check that did not write new results says so, never 'Re-checked'", async (t) => {
  const report = join(tempDir('recheck', t), 'check.json');
  /** @param {string} checkedAt */
  const rows = (checkedAt) =>
    writeFileSync(report, JSON.stringify({ rows: [{ id: 'a--one', checkedAt }] }));
  const ids = ['a--one'];
  const again = '; run `pxsig check a--one`';
  /** @type {unknown[]} */
  const asked = [];
  /** @type {Parameters<typeof recheckRestored>[0]} */
  const ok = async (name, a) => {
    asked.push([name, a]);
    rows(new Date().toISOString());
    return /** @type {never} */ ({ checked: 1 });
  };
  assert.equal(
    await recheckRestored(ok, ids, report),
    'Re-checked against the restored baselines.'
  );
  assert.deepEqual(asked, [['check', { ids }]]);
  /** @type {Parameters<typeof recheckRestored>[0]} */
  const broken = async () => {
    throw new Error('Storybook is not reachable');
  };
  assert.equal(
    await recheckRestored(broken, ['a--one', 'a--two'], report),
    'Not re-checked: Storybook is not reachable; run `pxsig check a--one a--two`'
  );
  /** @type {Parameters<typeof recheckRestored>[0]} */
  const slow = async () => /** @type {never} */ ({ timedOut: true, queued: 1 });
  assert.equal(
    await recheckRestored(slow, ids, report),
    `Not re-checked: the check is still running${again}`
  );
  // A check that exits without writing its report (killed, or a crash) leaves the old row.
  rows('2020-01-01T00:00:00.000Z');
  /** @type {Parameters<typeof recheckRestored>[0]} */
  const crashed = async () => /** @type {never} */ ({ checked: 1, log: 'TypeError: boom' });
  assert.equal(
    await recheckRestored(crashed, ids, report),
    `Not re-checked: no new result for a--one${again}`
  );
  /** @type {Parameters<typeof recheckRestored>[0]} */
  const none = async () =>
    /** @type {never} */ ({ checked: 0, note: 'nothing queued: no entry matches the selection' });
  assert.equal(
    await recheckRestored(none, ids, report),
    `Not re-checked: no new result for a--one (nothing queued: no entry matches the selection)${again}`
  );
});
