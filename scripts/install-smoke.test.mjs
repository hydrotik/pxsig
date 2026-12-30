/**
 * install-smoke.test.mjs — install-smoke.mjs's command line (scripts/lib/install-smoke-flags.mjs).
 *
 *   node --test scripts/install-smoke.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { smokeArgs } from './lib/install-smoke-flags.mjs';
import { usageError } from './lib/test-flags.mjs';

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

test('--engine followed by another flag is a usage error, not an engine named --keep', (t) => {
  const stderr = usageError(t, () => smokeArgs(['--engine', '--keep']));
  assert.match(stderr, /'--engine' argument is ambiguous/);
  assert.match(stderr, /^usage: node scripts\/install-smoke\.mjs/m);
});

test('an empty --engine is a usage error, not the default engine', (t) => {
  assert.match(
    usageError(t, () => smokeArgs(['--engine', ''])),
    /^usage: node scripts\/install-smoke/m
  );
});
