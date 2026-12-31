/**
 * install-smoke.test.mjs — install-smoke.mjs's command line (scripts/lib/install-smoke-flags.mjs).
 *
 *   node --test scripts/install-smoke.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { smokeArgs } from './lib/install-smoke-flags.mjs';

test('the flags, and their defaults', () => {
  assert.deepEqual(
    { ...smokeArgs(['--engine', 'bin/pxsig', '--keep']) },
    {
      engine: 'bin/pxsig',
      keep: true,
    }
  );
  assert.deepEqual({ ...smokeArgs([]) }, { keep: false });
});
