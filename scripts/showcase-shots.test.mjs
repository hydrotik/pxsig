/**
 * showcase-shots.test.mjs — showcase-shots.mjs's command line (scripts/lib/showcase-shots-flags.mjs).
 *
 *   node --test scripts/showcase-shots.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { showcaseArgs } from './lib/showcase-shots-flags.mjs';

test('the flags, and their defaults', () => {
  assert.deepEqual(
    { ...showcaseArgs(['--serve', '--out', 'shots', '--raw']) },
    { serve: true, out: 'shots', raw: true }
  );
  assert.deepEqual({ ...showcaseArgs([]) }, { serve: false, raw: false });
});
