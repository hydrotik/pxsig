/**
 * kept-decisions.test.mjs — lib/kept-decisions.mjs: what a check keeps of the decisions on the
 * entries it rendered. A person's approval stays while the baseline holds the bytes it wrote and
 * the render passes; an accept while a11y.json holds the list it wrote and no violation is off it;
 * everything else goes.
 *
 *   node --test packages/pxsig/test/kept-decisions.test.mjs
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  afterCheckDecisions,
  keepOnDisk,
  keepsAccept,
  keepsApproval,
} from '../src/lib/kept-decisions.mjs';
import { tempDir } from './fixture.mjs';

const at = '2026-12-08T00:00:00.000Z';
const approval = { state: /** @type {const} */ ('approved'), at, batch: 'b1', after: 'aa' };
const pass = { id: 'x', pass: true };
/** @param {string[]} ids */
const found = (ids) => ({
  id: 'x',
  pass: true,
  a11y: {
    violations: ids.map((id) => ({ id, impact: 'serious', help: '', nodes: 1, targets: [] })),
  },
});
const accept = {
  state: /** @type {const} */ ('accepted'),
  at,
  before: null,
  after: ['color-contrast', 'label'],
};

test('an approval stays while the baseline holds the approved bytes and the render passes', () => {
  assert.equal(keepsApproval(approval, pass, 'aa'), true);
  assert.equal(keepsApproval(approval, pass, 'bb'), false, 'the baseline changed since');
  assert.equal(keepsApproval(approval, pass, null), false, 'the baseline file is gone');
  assert.equal(keepsApproval(approval, { id: 'x', pass: false }, 'aa'), false, 'render changed');
  assert.equal(keepsApproval(approval, { ...pass, error: 'timeout' }, 'aa'), false);
  assert.equal(keepsApproval(approval, { ...pass, skipped: true }, 'aa'), false);
  // A flaky row passes (it passed on a retry): the render changed at the first try.
  assert.equal(keepsApproval(approval, { ...pass, flaky: true }, 'aa'), false, 'flaky');
  // A drifting row passes: its approval stays.
  assert.equal(keepsApproval(approval, { ...pass, differs: true }, 'aa'), true, 'drift');
  // One that wrote an accessibility list keeps it only with `a11yAfter` (0.7.7's has none).
  const listed = { ...approval, a11yBefore: null };
  assert.equal(keepsApproval(listed, pass, 'aa'), false, 'no a11yAfter');
  assert.equal(keepsApproval({ ...listed, a11yAfter: ['label'] }, pass, 'aa'), true);
  assert.equal(keepsApproval(approval, undefined, 'aa'), false, 'not rendered');
  const { after: _after, ...noAfter } = approval;
  assert.equal(keepsApproval(noAfter, pass, 'aa'), false, 'no bytes on record');
  assert.equal(keepsApproval({ state: 'rejected', at, after: 'aa' }, pass, 'aa'), false);
  // A person's review ("Mark reviewed") stays on the same terms: an assistant's check would
  // otherwise clear it and let the assistant's reject take its place.
  const reviewed = { state: /** @type {const} */ ('reviewed'), at, batch: 'b2', after: 'aa' };
  assert.equal(keepsApproval(reviewed, pass, 'aa'), true, 'a review stays');
  assert.equal(keepsApproval(reviewed, pass, 'bb'), false, 'other bytes since');
  assert.equal(keepsApproval(reviewed, { id: 'x', pass: false }, 'aa'), false, 'render changed');
  assert.equal(keepsApproval(reviewed, { ...pass, flaky: true }, 'aa'), false, 'flaky');
});

test('an accept stays while a11y.json holds its list and no violation is off it', () => {
  const list = ['color-contrast', 'label'];
  assert.equal(keepsAccept(accept, found(['label']), list), true);
  assert.equal(keepsAccept(accept, found([]), list), true);
  assert.equal(keepsAccept(accept, found(['region']), list), false, 'a new violation');
  assert.equal(keepsAccept(accept, found(['label']), ['label']), false, 'the list changed since');
  assert.equal(keepsAccept(accept, found(['label']), null), false, 'no list');
  assert.equal(keepsAccept(accept, { id: 'x', pass: true }, list), false, 'no axe results');
  assert.equal(keepsAccept(accept, { ...found([]), error: 'timeout' }, list), false);
  const { after: _after, ...noAfter } = accept;
  assert.equal(keepsAccept(noAfter, found([]), list), false, 'recorded without `after`');
  assert.equal(keepsAccept({ state: 'rejected', at }, found([]), list), false);
});

test('afterCheckDecisions: only the rendered entries, a rejection always goes', () => {
  /** @type {string[]} */
  const asked = [];
  const files = {
    review: {
      kept: approval,
      moved: approval,
      rejected: { state: /** @type {const} */ ('rejected'), at, via: 'dashboard' },
      other: { state: /** @type {const} */ ('rejected'), at },
    },
    a11yReview: {
      kept: accept,
      rejected: { state: /** @type {const} */ ('rejected'), at },
    },
  };
  const changed = afterCheckDecisions(
    files,
    [
      ['kept', { ...found(['label']), id: 'kept' }],
      ['moved', { id: 'moved', pass: true }],
      ['rejected', { id: 'rejected', pass: false, a11y: { violations: [] } }],
    ],
    {
      sha: (id) => (asked.push(id), id === 'kept' ? 'aa' : 'cc'),
      accepted: { kept: ['color-contrast', 'label'] },
    }
  );
  assert.equal(changed, true);
  assert.deepEqual(Object.keys(files.review), ['kept', 'other'], 'not rendered: kept as it was');
  assert.deepEqual(Object.keys(files.a11yReview), ['kept']);
  assert.deepEqual(asked, ['kept', 'moved'], 'the baseline is read for an approval only');
  assert.equal(
    afterCheckDecisions(files, [['kept', { ...found([]), id: 'kept' }]], {
      sha: () => 'aa',
      accepted: { kept: ['color-contrast', 'label'] },
    }),
    false
  );
});

test('afterCheckDecisions: a row without axe results leaves the accessibility decisions', () => {
  const now = { sha: () => null, accepted: { x: ['color-contrast', 'label'] } };
  const rejected = { state: /** @type {const} */ ('rejected'), at };
  const files = { review: {}, a11yReview: { x: accept, y: rejected } };
  // `--no-a11y`, or axe did not run: accessibility was not checked.
  afterCheckDecisions(
    files,
    [
      ['x', { id: 'x', pass: true }],
      ['y', { id: 'y', pass: false }],
    ],
    now
  );
  assert.deepEqual(files.a11yReview, { x: accept, y: rejected });
  // A render error drops them, as before.
  afterCheckDecisions(files, [['x', { id: 'x', pass: false, error: 'timeout' }]], now);
  assert.deepEqual(files.a11yReview, { y: rejected });
});

test("`pxsig check --only`'s files: an approval and an accept kept, the others as they were", (t) => {
  const root = tempDir('kept', t);
  const reports = join(root, 'reports');
  mkdirSync(reports);
  const sig = join(root, 'a.psig');
  writeFileSync(sig, 'the approved bytes');
  const sha = createHash('sha256').update(readFileSync(sig)).digest('hex');
  const a11y = join(root, 'a11y.json');
  writeFileSync(a11y, JSON.stringify({ a: ['label'] }));
  const rejected = { state: 'rejected', at, via: 'dashboard' };
  const review = { a: { ...approval, after: sha }, b: rejected, gone: rejected };
  const a11yReview = { a: { ...accept, after: ['label'] }, gone: rejected };
  writeFileSync(join(reports, 'review.json'), JSON.stringify(review));
  writeFileSync(join(reports, 'a11y-review.json'), JSON.stringify(a11yReview));
  const at2 = { reports, a11y, root };
  const entries = [
    { id: 'a', sig: 'a.psig' },
    { id: 'b', sig: 'b.psig' },
  ];
  // Only `a` rendered (`--only a`): it passes, and axe found only the accepted rule.
  keepOnDisk(at2, entries, [['a', { ...found(['label']), id: 'a' }]], { manifest: true });
  /** @param {string} name */
  const read = (name) => JSON.parse(readFileSync(join(reports, name), 'utf8'));
  assert.deepEqual(read('review.json'), { a: review.a, b: rejected }, '`gone` left the manifest');
  assert.deepEqual(read('a11y-review.json'), { a: a11yReview.a });

  // A render that fails, with a violation off the list, drops both; a file left empty goes.
  keepOnDisk(at2, entries, [['a', { ...found(['region']), id: 'a', pass: false }]], {
    manifest: true,
  });
  assert.deepEqual(read('review.json'), { b: rejected });
  assert.ok(!existsSync(join(reports, 'a11y-review.json')));
});
