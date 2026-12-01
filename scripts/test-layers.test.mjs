import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aggregate, declared, failures, lowered, report } from './lib/test-layers.mjs';

/**
 * @param {string} file
 * @param {Partial<{ top: boolean, processes: number, browsers: number, ms: number }>} [o]
 */
const r = (file, o = {}) => ({ file, top: true, processes: 0, browsers: 0, ms: 0, ...o });

test("a file's layer is the highest of its records; its time is its own process's", () => {
  const observed = aggregate([
    r('a.test.mjs', { processes: 2, ms: 900 }),
    r('a.test.mjs', { top: false, browsers: 1, ms: 5 }),
    r('b.test.mjs', { ms: 40 }),
    r('c.test.mjs', { top: false, processes: 1 }),
  ]);
  assert.deepEqual(Object.fromEntries(observed), {
    'a.test.mjs': { layer: 'browser', ms: 900 },
    'b.test.mjs': { layer: 'in-process', ms: 40 },
    'c.test.mjs': { layer: 'process', ms: 0 },
  });
});

test('a declared layer needs a reason of at least 10 characters', () => {
  assert.equal(declared('// test-layer: browser — focus order exists only in a page'), 'browser');
  assert.equal(declared('// test-layer: process - the CLI exit code is the contract'), 'process');
  assert.equal(declared('// test-layer: browser — because'), null);
  assert.equal(declared('// test-layer: in-process — nothing to declare here'), null);
  assert.equal(declared('no line at all'), null);
});

test('a file may run at its recorded or declared layer, never above it', () => {
  const observed = aggregate([
    r('old.test.mjs', { browsers: 1 }),
    r('grew.test.mjs', { browsers: 1 }),
    r('new.test.mjs', { processes: 1 }),
    r('said.test.mjs', { browsers: 1 }),
    r('unit.test.mjs'),
  ]);
  const baseline = { 'old.test.mjs': 'browser', 'grew.test.mjs': 'process' };
  const said = (/** @type {string} */ f) => (f === 'said.test.mjs' ? 'browser' : null);
  assert.deepEqual(failures(observed, /** @type {never} */ (baseline), said), [
    { file: 'grew.test.mjs', layer: 'browser', allowed: 'process' },
    { file: 'new.test.mjs', layer: 'process', allowed: 'in-process' },
  ]);
});

test('--update lowers and drops entries, never raises or adds one', () => {
  const observed = aggregate([
    r('down.test.mjs', { processes: 1 }),
    r('unit.test.mjs'),
    r('up.test.mjs', { browsers: 1 }),
    r('new.test.mjs', { browsers: 1 }),
  ]);
  const baseline = /** @type {const} */ ({
    'down.test.mjs': 'browser',
    'unit.test.mjs': 'process',
    'up.test.mjs': 'process',
    'gone.test.mjs': 'browser',
    'unrun.test.mjs': 'browser',
  });
  const exists = (/** @type {string} */ f) => f !== 'gone.test.mjs';
  assert.deepEqual(lowered(observed, { ...baseline }, exists), {
    'down.test.mjs': 'process',
    'unrun.test.mjs': 'browser',
    'up.test.mjs': 'process',
  });
});

test('the census counts files per package and layer, and lists the slowest', () => {
  const md = report(
    aggregate([
      r('packages/pxsig/test/a.test.mjs', { processes: 1, ms: 3000 }),
      r('packages/pxsig/test/b.test.mjs', { ms: 100 }),
      r('scripts/c.test.mjs', { browsers: 1, ms: 9000 }),
    ]),
    2
  );
  assert.match(md, /\| packages\/pxsig \| 2 \| 1 \(50%\) \| 1 \(50%\) \| 0 \(0%\) \|/);
  assert.match(md, /\| scripts \| 1 \| 0 \(0%\) \| 0 \(0%\) \| 1 \(100%\) \|/);
  assert.match(md, /\| \*\*All\*\* \| 3 \| 1 \(33%\) \| 1 \(33%\) \| 1 \(33%\) \|/);
  assert.match(
    md,
    /Slowest 2:[\s\S]*scripts\/c\.test\.mjs \| browser \| 9\.0 \|\n\| packages\/pxsig\/test\/a/
  );
  assert.doesNotMatch(md, /b\.test\.mjs \| in-process/);
});
