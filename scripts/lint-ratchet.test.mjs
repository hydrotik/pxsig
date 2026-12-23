import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countWarnings, lowered, ratchet, regressions, total } from './lib/lint-ratchet.mjs';

/**
 * @param {string} filename
 * @param {string} code
 */
const d = (filename, code, severity = 'warning') => ({ filename, code, severity });

test('counts warnings per file and rule, ignoring errors, with forward slashes', () => {
  const counts = countWarnings([
    d('a\\x.mjs', 'eslint(no-unused-vars)'),
    d('a/x.mjs', 'eslint(no-unused-vars)'),
    d('a/x.mjs', 'react(rules-of-hooks)', 'error'),
  ]);
  assert.deepEqual(counts, { 'a/x.mjs': { 'eslint(no-unused-vars)': 2 } });
  assert.equal(total(counts), 2);
});

test('a file that gains a warning of any rule is a regression; one that loses one is not', () => {
  const baseline = { 'a.mjs': { r1: 2 } };
  assert.deepEqual(regressions(baseline, { 'a.mjs': { r1: 1 } }), []);
  assert.deepEqual(regressions(baseline, { 'a.mjs': { r1: 2, r2: 1 } }), [
    { file: 'a.mjs', rule: 'r2', allowed: 0, count: 1 },
  ]);
  assert.deepEqual(regressions(baseline, { 'b.mjs': { r1: 1 } }), [
    { file: 'b.mjs', rule: 'r1', allowed: 0, count: 1 },
  ]);
});

test('lowering keeps only what is left and never raises a count', () => {
  const baseline = { 'a.mjs': { r1: 3, r2: 1 }, 'b.mjs': { r1: 1 } };
  assert.deepEqual(lowered(baseline, { 'a.mjs': { r1: 2, r3: 5 } }), { 'a.mjs': { r1: 2 } });
});

test('a missing baseline fails unless --init records one', () => {
  const current = { 'a.mjs': { r1: 1 } };
  const missing = ratchet({ baseline: null, current, init: false, update: false });
  assert.equal(missing.exit, 2);
  assert.equal(missing.write, null);
  assert.match(missing.err.join('\n'), /missing/);
  const init = ratchet({ baseline: null, current, init: true, update: false });
  assert.equal(init.exit, 0);
  assert.deepEqual(init.write, current);
});

test('a run fails on a regression, and --update writes only the lowered baseline', () => {
  const baseline = { 'a.mjs': { r1: 2 } };
  const worse = ratchet({ baseline, current: { 'a.mjs': { r1: 3 } }, init: false, update: true });
  assert.equal(worse.exit, 1);
  assert.equal(worse.write, null);
  const ok = ratchet({ baseline, current: { 'a.mjs': { r1: 1 } }, init: false, update: false });
  assert.deepEqual([ok.exit, ok.write], [0, null]);
  const up = ratchet({ baseline, current: { 'a.mjs': { r1: 1 } }, init: false, update: true });
  assert.deepEqual([up.exit, up.write], [0, { 'a.mjs': { r1: 1 } }]);
});
