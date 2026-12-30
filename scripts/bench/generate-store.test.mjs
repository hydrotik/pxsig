/**
 * generate-store.test.mjs — generate-store.mjs's command line (`storeArgs`).
 *
 *   node --test scripts/bench/generate-store.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { usageError } from '../lib/test-flags.mjs';
import { storeArgs } from './generate-store.mjs';

test('the folder and the seed, in either order; the seed is 1 when not given', () => {
  assert.deepEqual(storeArgs(['out', '--seed', '5']), { dir: 'out', seed: 5 });
  assert.deepEqual(storeArgs(['--seed', '5', 'out']), { dir: 'out', seed: 5 });
  assert.deepEqual(storeArgs(['out']), { dir: 'out', seed: 1 });
});

test('--seed without its value, or no folder, is a usage error', (t) => {
  assert.match(
    usageError(t, () => storeArgs(['out', '--seed'])),
    /'--seed <value>' argument missing/
  );
  assert.match(
    usageError(t, () => storeArgs([])),
    /^usage: node scripts\/bench\/generate-store/m
  );
});

test('a --seed that is empty or not an integer is a usage error, not seed 0 or NaN', (t) => {
  for (const seed of ['', ' ', 'x', '1.5', '0x10', '1e3'])
    assert.match(
      usageError(t, () => storeArgs(['out', '--seed', seed])),
      /^usage: /m
    );
});
