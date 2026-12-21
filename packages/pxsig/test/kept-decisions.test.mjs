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
  currentReview,
  decisionHolds,
  keepOnDisk,
  keepsAccept,
  keepsApproval,
  holdsIn,
  readCurrentReview,
  readReports,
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

test('decisionHolds: on the row it was made on, or on a later check that keeps it', () => {
  const made = { id: 'x', pass: false, checkedAt: '2026-12-07T00:00:00.000Z', renderSha256: 'r1' };
  const since = { ...made, checkedAt: '2026-12-09T00:00:00.000Z', renderSha256: 'r2' };
  assert.equal(decisionHolds(approval, made), true, 'its own row');
  assert.equal(decisionHolds({ ...approval, render: 'r1' }, made), true, 'its own render');
  // A row checked before the decision leaves it standing, whatever its render (`holdsIn` asks the
  // manifest's own row for the render).
  assert.equal(decisionHolds({ ...approval, render: 'r0' }, made), true, 'checked before');
  // Checked since against other bytes (baselines taken from another branch): it decides nothing.
  assert.equal(decisionHolds(approval, { ...since, baselineSha256: 'bb' }), false, 'other bytes');
  // Checked since against the approved bytes: as a check here keeps it.
  const kept = { ...since, pass: true, baselineSha256: 'aa' };
  assert.equal(decisionHolds(approval, kept), true, 'passes against them');
  assert.equal(decisionHolds(approval, { ...kept, pass: false }), false, 'fails against them');
  assert.equal(decisionHolds(approval, { ...kept, flaky: true }), false, 'passed on a retry');
  assert.equal(
    decisionHolds(approval, { ...kept, skipped: true, inherited: true }),
    true,
    'carried'
  );
  const reviewed = { state: /** @type {const} */ ('reviewed'), at, after: 'aa' };
  assert.equal(decisionHolds(reviewed, kept), true, 'a review, as an approval');
  const rejected = { state: /** @type {const} */ ('rejected'), at, render: 'r1' };
  assert.equal(decisionHolds(rejected, made), true, 'the rejected render');
  assert.equal(decisionHolds(rejected, { ...kept, renderSha256: 'r1' }), false, 'checked since');
  // A row that cannot say (no check time), or none: as before.
  assert.equal(decisionHolds(approval, { id: 'x', pass: false }), true, 'no check time');
  assert.equal(decisionHolds(approval, undefined), true, 'no row');
  // A time that does not parse counts as since: the decision is judged as one checked after it.
  const { at: _at, ...undated } = approval;
  assert.equal(
    decisionHolds(/** @type {any} */ (undated), { ...since, baselineSha256: 'bb' }),
    false
  );
  assert.equal(decisionHolds({ ...approval, at: 'garbled' }, kept), true, 'a check that keeps it');
  // A row before pxsig 0.7.8 compared no recorded bytes: taken as the approved ones.
  const { baselineSha256: _b, ...unknownBytes } = kept;
  assert.equal(decisionHolds(approval, unknownBytes), true, 'no baselineSha256, passes');
  assert.equal(decisionHolds(approval, { ...unknownBytes, pass: false }), false, 'and fails');
  // A decision that recorded its row is on it whatever the clocks say (a CI clock ahead).
  const ahead = { ...made, checkedAt: '2026-12-09T00:00:00.000Z', baselineSha256: 'o' };
  assert.equal(decisionHolds({ ...approval, render: 'r1', baseline: 'o' }, ahead), true, 'skew');
  assert.equal(decisionHolds(approval, ahead), false, 'an older record goes by the clock');
  // The same render compared with another baseline since (main's taken): not its row.
  assert.equal(
    decisionHolds({ ...approval, render: 'r1', baseline: 'p' }, ahead),
    false,
    'other baseline'
  );
});

/**
 * A store's reports/ with these reports.
 * @param {Record<string, unknown>} files name → its JSON
 */
function reportsDir(files) {
  const reports = join(tempDir('reports'), 'reports');
  mkdirSync(reports);
  for (const [name, v] of Object.entries(files))
    writeFileSync(join(reports, name), JSON.stringify(v));
  return reports;
}

test("holdsIn: a decision is judged on its own manifest's row, and on every report's", () => {
  const old = '2026-12-01T00:00:00.000Z';
  const recent = '2026-12-09T00:00:00.000Z';
  // A mode suite's entry is the project's too: check.json has a newer row of another render.
  const reports = reportsDir({
    'check.json': {
      rows: [{ id: 'x', checkedAt: recent, renderSha256: 'a', baselineSha256: 'o', pass: false }],
    },
    'check-dark.json': {
      rows: [{ id: 'x', checkedAt: old, renderSha256: 'b', baselineSha256: 'o', pass: false }],
    },
    'check-broken.json': { broken: true },
  });
  const all = readReports(reports);
  assert.deepEqual(new Set(all.keys()), new Set([null, 'dark']), 'one without rows adds none');
  const inSuite = { ...approval, at: recent, render: 'b', baseline: 'o', suite: 'dark' };
  assert.equal(holdsIn(inSuite, 'x', all), true, "its suite's row");
  assert.equal(holdsIn({ ...inSuite, suite: null }, 'x', all), false, "the project's row");
  assert.equal(holdsIn({ ...inSuite, suite: 'gone' }, 'x', all), true, 'no row: it holds');
  assert.equal(holdsIn({ ...inSuite, render: 'c' }, 'x', all), false, 'another render, its row');
  // Its own row of another render ends it even with no check time; another report's would not.
  const undatedOwn = readReports(reports, {
    suite: 'dark',
    rows: [{ id: 'x', renderSha256: 'c' }],
  });
  assert.equal(holdsIn({ ...inSuite, at: '2026-12-10T00:00:00.000Z' }, 'x', undatedOwn), false);
  // Another report's row checked since that does not keep it: it goes, whatever its own row says.
  const later = { ...inSuite, at: old };
  assert.equal(holdsIn(later, 'x', all), false, "check.json's row checked since fails");
  // An older record (no `suite`): every dated row must leave it standing.
  const older = { ...approval, at: '2026-12-05T00:00:00.000Z' };
  assert.equal(holdsIn(older, 'x', all), false, "check.json's row checked since fails");
  assert.equal(holdsIn({ ...older, at: recent }, 'x', all), true, 'every row predates it');
  // A row the reader parsed is used as it is.
  const own = readReports(reports, {
    suite: 'dark',
    rows: [{ id: 'x', checkedAt: '2026-12-10T00:00:00.000Z', pass: false }],
  });
  assert.equal(holdsIn({ ...older, at: recent }, 'x', own), false, 'the parsed row, not the file');
  assert.deepEqual(readCurrentReview(join(reports, 'none')), {}, 'no reports folder');
});

test('holdsIn: an undated row does not stand in for a dated one', () => {
  const recent = '2026-12-09T00:00:00.000Z';
  // check/report.mjs writes a never-checked row with no check time; check-b.json's is dated.
  const reports = reportsDir({
    'check-a.json': { rows: [{ id: 'w', skipped: true, pass: true, inherited: false }] },
    'check-b.json': { rows: [{ id: 'w', checkedAt: recent, pass: false, baselineSha256: 'o' }] },
    'review.json': { w: approval },
  });
  assert.deepEqual(readCurrentReview(reports), {}, "judged by check-b.json's row");
  assert.deepEqual(
    currentReview({ w: approval }, readReports(reports, { suite: 'b', rows: [] })),
    { w: approval },
    'no dated row: it holds'
  );
});
