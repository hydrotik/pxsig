/**
 * env-retake.test.mjs — what `pxsig check --update --kind environment` writes (check/update.mjs,
 * `environmentOnly`): of the run's verdicts, each with its render's environment against its
 * baseline's, the passing entries from a different environment; it keeps the ones from the same or
 * a minor-only different one, and refuses the rest with why.
 *
 *   node --test packages/pxsig/test/env-retake.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { environmentOnly } from '../src/check/update.mjs';

const env = (/** @type {string} */ id, /** @type {Record<string, unknown>} */ o = {}) => ({
  id,
  browser: { name: 'chromium', version: '141.0.0' },
  os: { platform: 'linux', arch: 'x64' },
  pxsig: '0.7.8',
  ...o,
});
const current = { chromium: env('now') };
const envs = {
  now: current.chromium,
  mac: env('mac', { os: { platform: 'darwin', arch: 'arm64' } }),
  older: env('older', { pxsig: '0.7.7' }),
};

/**
 * An engine verdict: compared under the color rule, passing unless said otherwise.
 * @param {string} id
 * @param {Record<string, unknown>} [o]
 */
const verdict = (id, o = {}) => [
  id,
  { id, pass: true, metrics: {}, color: null, baselineEnv: 'mac', ...o },
];

test('a re-take writes passing entries from a different environment only', () => {
  const ids = ['moved', 'unrecorded', 'minor', 'same', 'changed', 'new', 'broken'];
  const rows = new Map(
    /** @type {[string, never][]} */ ([
      verdict('moved'),
      verdict('unrecorded', { baselineEnv: undefined }),
      verdict('minor', { baselineEnv: 'older' }),
      verdict('same', { baselineEnv: 'now' }),
      verdict('changed', { pass: false }),
      verdict('new', { error: 'no baseline sig at x.psig', metrics: undefined }),
      verdict('broken'),
    ])
  );
  const render = new Map(
    ids.map((id) => [id, id === 'broken' ? { id, error: 'timeout' } : { id, png: `${id}.png` }])
  );
  const out = environmentOnly({
    entries: /** @type {never[]} */ (ids.map((id) => ({ id, story: id }))),
    rows,
    render,
    envs: /** @type {never} */ (envs),
    current: /** @type {never} */ (current),
    manifest: { defaultMode: 'dark' },
  });
  assert.deepEqual(out.take, ['moved', 'unrecorded']);
  assert.deepEqual(out.kept, ['minor', 'same']);
  assert.deepEqual(out.refused, [
    { id: 'changed', why: 'fails the gate' },
    { id: 'new', why: 'new: no baseline to re-take' },
    { id: 'broken', why: 'did not render or could not be compared' },
  ]);
});
