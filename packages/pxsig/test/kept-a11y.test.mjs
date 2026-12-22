/**
 * kept-a11y.test.mjs — lib/kept-a11y.mjs: an accessibility decision in a11y-review.json counts
 * only while the store's check reports bear it out, as a visual one does (kept-decisions.test.mjs).
 *
 *   node --test packages/pxsig/test/kept-a11y.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  a11yDecisionHolds,
  a11yHoldsIn,
  currentA11yReview,
  readCurrentA11yReview,
} from '../src/lib/kept-a11y.mjs';
import { readReports } from '../src/lib/kept-decisions.mjs';
import { tempDir } from './fixture.mjs';

const at = '2026-12-08T00:00:00.000Z';
const before = '2026-12-01T00:00:00.000Z';
const since = '2026-12-09T00:00:00.000Z';
const list = ['color-contrast', 'label'];
const accept = { state: /** @type {const} */ ('accepted'), at, before: null, after: list };
const rejected = { state: /** @type {const} */ ('rejected'), at };
/**
 * A row with these axe violations.
 * @param {string[]} ids
 * @param {Record<string, unknown>} [more]
 */
const row = (ids, more = {}) => ({
  id: 'x',
  pass: true,
  a11y: {
    violations: ids.map((id) => ({ id, impact: 'serious', help: '', nodes: 1, targets: [] })),
  },
  ...more,
});

test('a11yDecisionHolds: until a check since that does not keep it', () => {
  assert.equal(a11yDecisionHolds(accept, undefined, list), true, 'no row');
  assert.equal(a11yDecisionHolds(accept, row(['x'], { checkedAt: before }), list), true, 'before');
  // A check since: an accept stays while a11y.json holds its list and no violation is off it.
  const later = row(['label'], { checkedAt: since });
  assert.equal(a11yDecisionHolds(accept, later, list), true, 'kept by the check since');
  assert.equal(a11yDecisionHolds(accept, later, ['label']), false, 'the list moved');
  const off = row(['label', 'region'], { checkedAt: since });
  assert.equal(a11yDecisionHolds(accept, off, list), false, 'a violation off the list');
  assert.equal(a11yDecisionHolds(rejected, later, list), false, 'a rejection goes');
  // A row that did not check accessibility leaves it; a render error ends it.
  const noAxe = { id: 'x', pass: false, checkedAt: since };
  assert.equal(a11yDecisionHolds(rejected, noAxe, list), true, '--no-a11y');
  const failed = { id: 'x', error: 'boom', checkedAt: since };
  assert.equal(a11yDecisionHolds(accept, failed, list), false, 'a render error');
  // The row the decision recorded, whatever the clocks say: the same render and violations.
  const made = row(['region'], { checkedAt: since, renderSha256: 'r1' });
  const onR1 = { ...rejected, render: 'r1', found: ['region'] };
  // A rejection stands over a later check of the same render and violations, as a visual one; a
  // check by the server or a `pxsig check` writing check.json still clears it (keepOnDisk).
  assert.equal(a11yDecisionHolds(onR1, made, list), true, 'its own row, checked since: stands');
  const errored = { ...made, error: 'engine failed' };
  assert.equal(a11yDecisionHolds(onR1, errored, list), false, 'its own row with an error');
  const skipped = { ...made, skipped: true };
  assert.equal(a11yDecisionHolds(onR1, skipped, list), false, 'its own row, skipped');
  assert.equal(a11yDecisionHolds({ ...onR1, render: 'r0' }, made, list), false, 'another');
  // The same pixels do not decide axe's results.
  const more = row(['label', 'region'], { checkedAt: since, renderSha256: 'r1' });
  assert.equal(a11yDecisionHolds(onR1, more, list), false, 'a rejection, other violations');
  const { found: _f, ...noFound } = onR1;
  assert.equal(a11yDecisionHolds(noFound, made, list), false, 'recorded without found');
  const acceptR1 = { ...accept, after: ['label'], render: 'r1', found: ['label'] };
  const sameRender = row(['label', 'region'], { checkedAt: since, renderSha256: 'r1' });
  assert.equal(a11yDecisionHolds(acceptR1, sameRender, ['label']), false, 'a violation off it');
  const sameRow = row(['label'], { checkedAt: since, renderSha256: 'r1' });
  assert.equal(a11yDecisionHolds(acceptR1, sameRow, []), false, 'the list moved');
  assert.equal(a11yDecisionHolds(acceptR1, sameRow, ['label']), true, 'its own row, its list');
  // No check time and no render: it stands; a time that does not parse counts as since.
  assert.equal(a11yDecisionHolds(rejected, row(['region']), list), true, 'undated');
  assert.equal(a11yDecisionHolds({ ...rejected, at: 'garbled' }, later, list), false, 'garbled');
  // A carried row is the verdict of the check that made it.
  const carried = row(['label'], { checkedAt: since, skipped: true, inherited: true });
  assert.equal(a11yDecisionHolds(accept, carried, list), true, 'carried');
});

/**
 * A store's reports/ with these files.
 * @param {Record<string, unknown>} files name → its JSON
 */
function reportsDir(files) {
  const reports = join(tempDir('reports'), 'reports');
  mkdirSync(reports);
  for (const [name, v] of Object.entries(files))
    writeFileSync(join(reports, name), JSON.stringify(v));
  return reports;
}

test("a11yHoldsIn: judged on its own manifest's row, and on every report's", () => {
  const reports = readReports(
    reportsDir({
      'check.json': { rows: [row(['region'], { checkedAt: since, renderSha256: 'a' })] },
      'check-dark.json': { rows: [row(['region'], { checkedAt: before, renderSha256: 'b' })] },
    })
  );
  const base = { x: list };
  const inSuite = { ...rejected, at: since, render: 'b', found: ['region'], suite: 'dark' };
  assert.equal(a11yHoldsIn(inSuite, 'x', reports, base), true, "its suite's row");
  assert.equal(a11yHoldsIn({ ...inSuite, suite: null }, 'x', reports, base), false, 'project');
  assert.equal(a11yHoldsIn({ ...inSuite, render: 'c' }, 'x', reports, base), false, 'other render');
  // check.json's row was checked since an older decision, and does not keep a rejection.
  assert.equal(a11yHoldsIn({ ...rejected }, 'x', reports, base), false, 'checked since');
});

test('readCurrentA11yReview: a report brought in ends a stale accept', () => {
  // CI's check.json copied in: the accepted list on this branch, a new violation off it.
  const reports = reportsDir({
    'check.json': { rows: [row(['label', 'region'], { checkedAt: since })] },
    'a11y-review.json': { x: accept, y: rejected },
  });
  const a11y = join(reports, '..', 'a11y.json');
  writeFileSync(a11y, JSON.stringify({ x: list }));
  assert.deepEqual(readCurrentA11yReview(reports, a11y), { y: rejected }, 'y has no row');
  // Without the new violation the check since keeps the accept.
  const kept = readReports(reports, { rows: [row(['label'], { checkedAt: since })] });
  assert.deepEqual(currentA11yReview({ x: accept }, kept, { x: list }), { x: accept });
  assert.deepEqual(readCurrentA11yReview(join(reports, 'none'), a11y), {}, 'no reports folder');
});
