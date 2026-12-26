/**
 * env-retake.test.mjs — what `pxsig check --update --kind environment` writes (check/update.mjs,
 * `environmentOnly`): of the run's verdicts, each with its render's environment against its
 * baseline's, the passing entries from a different environment; it keeps the ones from the same or
 * a minor-only different one, and refuses the rest with why. And an `--update` stops on an
 * a11y.json it cannot read before it asks or writes anything.
 *
 *   node --test packages/pxsig/test/env-retake.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { environmentOnly, update } from '../src/check/update.mjs';
import { tempDir } from './fixture.mjs';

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
      verdict('new', {
        error: 'no baseline sig at x.psig',
        code: 'no-baseline',
        metrics: undefined,
      }),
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

test('an --update stops on an a11y.json it cannot read, before it asks or writes', async (t) => {
  const a11yBaselinePath = join(tempDir('update-a11y', t), 'a11y.json');
  writeFileSync(a11yBaselinePath, '{\n<<<<<<< HEAD\n}\n');
  let closed = false;
  const S = /** @type {never} */ ({
    P: { workspaceRoot: tempDir('update-ws', t), store: { a11y: a11yBaselinePath } },
    kind: null,
    die: (/** @type {string} */ m) => {
      throw new Error(`died: ${m}`);
    },
  });
  const prep = /** @type {never} */ ({
    pool: { close: async () => void (closed = true) },
    // Reached only past the a11y.json read: the write is fenced first.
    fence: () => assert.fail('nothing is written'),
  });
  const run = /** @type {never} */ ({ results: [], renderErrors: 0 });
  await assert.rejects(
    update(S, /** @type {never} */ ({ entries: [] }), prep, run),
    /^Error: died: cannot read .*a11y\.json: /
  );
  assert.ok(closed, 'the browser pool is closed');
});
