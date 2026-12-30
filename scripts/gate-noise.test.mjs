/**
 * gate-noise.test.mjs — tools/gate-noise.mjs's command line (tools/lib/gate-noise-flags.mjs).
 *
 *   node --test scripts/gate-noise.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { noiseArgs } from '../tools/lib/gate-noise-flags.mjs';
import { usageError } from './lib/test-flags.mjs';

test("each command's flags, as gate-noise.yml passes them", () => {
  const r = noiseArgs([
    'render',
    '--label',
    'a',
    '--out',
    'noise/a',
    '--runs',
    '2',
    '--build',
    'd',
  ]);
  assert.equal(r.cmd, 'render');
  assert.deepEqual({ ...r.flags }, { label: 'a', out: 'noise/a', runs: '2', build: 'd' });
  const c = noiseArgs(['compare', '--from', 'noise', '--json', 'r.json', '--summary', 's.md']);
  assert.equal(c.cmd, 'compare');
  assert.deepEqual({ ...c.flags }, { from: 'noise', json: 'r.json', summary: 's.md' });
});

test('a flag followed by another flag is a usage error, not its value', (t) => {
  const stderr = usageError(t, () => noiseArgs(['render', '--label', 'a', '--out', '--runs', '2']));
  assert.match(stderr, /'--out' argument is ambiguous/);
  assert.match(stderr, /^usage: node tools\/gate-noise\.mjs render/m);
});

test("another command's flag, or no command, is a usage error", (t) => {
  assert.match(
    usageError(t, () => noiseArgs(['compare', '--out', 'x'])),
    /Unknown option '--out'/
  );
  assert.match(
    usageError(t, () => noiseArgs([])),
    /^usage: /
  );
});

test('an empty value is a usage error: --from "" is not the current folder', (t) => {
  assert.match(
    usageError(t, () => noiseArgs(['compare', '--from', ''])),
    /^usage: /m
  );
  assert.match(
    usageError(t, () => noiseArgs(['render', '--label', 'a', '--out', 'o', '--build', ''])),
    /^usage: /m
  );
});
