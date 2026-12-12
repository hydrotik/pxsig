/**
 * review-undo.test.mjs — `pxsig approve undo <batch>` of a review ("Mark reviewed"): the review wrote
 * no baseline, so lib/approvals/undo.mjs lists it under `unmarked`, restores nothing and writes no
 * file; the undo line approve/log.mjs then logs (`kind: review`, `from: none`) voids the review.
 *
 *   node --test packages/pxsig/test/review-undo.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readLog, record, sha256, undo } from '../src/lib/approvals.mjs';
import { reviewState } from '../src/lib/integrity/unreviewed.mjs';
import { openProject } from '../src/lib/workspace.mjs';
import { fixture } from './fixture.mjs';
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
  const hash = String(sha256(f.sig(id)));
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
