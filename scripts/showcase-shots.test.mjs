/**
 * showcase-shots.test.mjs — showcase-shots.mjs's command line (scripts/lib/showcase-shots-flags.mjs).
 *
 *   node --test scripts/showcase-shots.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { showcaseArgs } from './lib/showcase-shots-flags.mjs';
import { usageError } from './lib/test-flags.mjs';

test('the flags, and their defaults', () => {
  assert.deepEqual(
    { ...showcaseArgs(['--serve', '--out', 'shots', '--raw']) },
    { serve: true, out: 'shots', raw: true }
  );
  assert.deepEqual({ ...showcaseArgs([]) }, { serve: false, raw: false });
});

test('--out followed by another flag is a usage error, not a folder named --raw', (t) => {
  const stderr = usageError(t, () => showcaseArgs(['--out', '--raw']));
  assert.match(stderr, /'--out' argument is ambiguous/);
  assert.match(stderr, /^usage: node scripts\/showcase-shots\.mjs/m);
});

test('an unknown flag is a usage error', (t) => {
  assert.match(
    usageError(t, () => showcaseArgs(['--serv'])),
    /Unknown option '--serv'/
  );
});

test('an empty --out is a usage error, not the current folder', (t) => {
  assert.match(
    usageError(t, () => showcaseArgs(['--out', ''])),
    /^usage: node scripts\/showcase-shots/m
  );
});
