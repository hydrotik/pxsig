import { test } from 'node:test';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { installSeededRandom, RANDOM_SEED } from '../src/lib/capture/seeded-random.mjs';

/**
 * Run `fn` with the seeded generator installed, then put the real one back.
 * @template T
 * @param {number} seed
 * @param {() => T} fn
 * @returns {T}
 */
function withSeeded(seed, fn) {
  const real = Math.random;
  try {
    installSeededRandom(seed);
    return fn();
  } finally {
    Math.random = real;
  }
}

/** @param {number} n */
const draw = (n) => Array.from({ length: n }, () => Math.random());

test('successive calls differ, so ids made from Math.random() do not collide', () => {
  const xs = withSeeded(RANDOM_SEED, () => draw(1000));
  assert.equal(new Set(xs).size, xs.length);
  const ids = withSeeded(RANDOM_SEED, () => draw(3).map((r) => `id_${r}`));
  assert.equal(new Set(ids).size, 3);
});

test('the same seed gives the same sequence: a capture is the same on every run', () => {
  assert.deepEqual(
    withSeeded(RANDOM_SEED, () => draw(50)),
    withSeeded(RANDOM_SEED, () => draw(50))
  );
  assert.notDeepEqual(
    withSeeded(RANDOM_SEED, () => draw(50)),
    withSeeded(RANDOM_SEED + 1, () => draw(50))
  );
});

test('values are in [0, 1) and spread over the range', () => {
  const xs = withSeeded(RANDOM_SEED, () => draw(10000));
  assert.ok(xs.every((/** @type {number} */ x) => x >= 0 && x < 1));
  const mean =
    xs.reduce((/** @type {number} */ a, /** @type {number} */ b) => a + b, 0) / xs.length;
  assert.ok(Math.abs(mean - 0.5) < 0.02, `mean ${mean}`);
  assert.ok(xs.some((x) => x < 0.1) && xs.some((x) => x > 0.9));
});

test('the function is self-contained, as an init script must be', () => {
  // Playwright sends the source text: run from it alone, in a fresh context with its own Math.
  const src = `(${installSeededRandom.toString()})(${RANDOM_SEED}); Array.from({ length: 5 }, () => Math.random())`;
  const inPage = vm.runInNewContext(src, {});
  assert.deepEqual(
    Array.from(inPage),
    withSeeded(RANDOM_SEED, () => draw(5))
  );
});
