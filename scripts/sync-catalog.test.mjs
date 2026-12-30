/**
 * sync-catalog.test.mjs — sync-catalog.mjs's command line (`catalogArgs`). What it copies is tested
 * in packages/pxsig/test/ui-catalog.test.mjs.
 *
 *   node --test scripts/sync-catalog.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { usageError } from './lib/test-flags.mjs';
import { catalogArgs } from './sync-catalog.mjs';

test('--from takes its value', () => {
  assert.equal(catalogArgs(['--from', '../checkout']), '../checkout');
});

test('--from followed by another flag is a usage error, not a checkout named --x', (t) => {
  assert.match(
    usageError(t, () => catalogArgs(['--from', '--x'])),
    /'--from' argument is ambiguous/
  );
});

test('no --from, or an empty one, is a usage error', (t) => {
  assert.match(
    usageError(t, () => catalogArgs([])),
    /^usage: node scripts\/sync-catalog/m
  );
  assert.match(
    usageError(t, () => catalogArgs(['--from', ''])),
    /^usage: node scripts\/sync-catalog/m
  );
});
