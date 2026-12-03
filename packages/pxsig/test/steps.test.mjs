// lib/steps.mjs and check/steps.mjs: the steps of `pxsig check --full`, as text, in process.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { stepRunner } from '../src/lib/steps.mjs';
import {
  browserReady,
  checkSteps,
  compared,
  entryDetail,
  rendered,
  retried,
  storybookReady,
  STEPS_ENV,
  stepsFormat,
  wrote,
} from '../src/check/steps.mjs';
import { elapsed } from '../src/lib/term.mjs';

// oxlint-disable-next-line no-control-regex -- no escape codes in plain output
const ANSI = /\x1b|\r/;

/**
 * stderr and stdout while `fn` runs.
 * @param {() => unknown} fn
 */
async function captured(fn) {
  const io = { err: '', out: '' };
  const [e, o] = [process.stderr.write, process.stdout.write];
  process.stderr.write = (/** @type {string} */ s) =>
    ((io.err += s), true);
  process.stdout.write = (/** @type {string} */ s) =>
    ((io.out += s), true);
  try {
    await fn();
  } finally {
    [process.stderr.write, process.stdout.write] = [e, o];
  }
  return io;
}

test('the format comes from the CLI; without it the check prints no steps', () => {
  assert.equal(stepsFormat({ [STEPS_ENV]: 'pretty' }), 'pretty');
  assert.equal(stepsFormat({ [STEPS_ENV]: 'plain' }), 'plain');
  assert.equal(stepsFormat({ [STEPS_ENV]: 'json' }), 'json');
  assert.equal(stepsFormat({}), 'json', 'run by the MCP tools or a repair: nothing extra');
});

test('times: seconds under a minute, minutes and seconds from there on', () => {
  assert.equal(elapsed(1400), '1.4 s');
  assert.equal(elapsed(59_940), '59.9 s');
  assert.equal(elapsed(59_960), '1:00');
  assert.equal(elapsed(391_000), '6:31');
  assert.equal(elapsed(-5), '0.0 s');
});

test("each step's last line says what it did", () => {
  assert.equal(entryDetail({ done: 0, total: 3 }), undefined);
  assert.equal(
    entryDetail({ done: 1, total: 3, entry: { id: 'a--b--dark', story: 'a--b', mode: 'dark' } }),
    'a--b · dark'
  );
  assert.equal(entryDetail({ done: 1, total: 3, entry: { id: 'a--b' } }), 'a--b');
  const env = /** @type {any} */ ({ browser: { name: 'chromium', version: '145.0.7632.6' } });
  assert.deepEqual(browserReady({ chromium: env }), [
    'Browser ready · chromium 145.0.7632.6',
    true,
  ]);
  assert.deepEqual(browserReady({}), ['Browser ready', true]);
  const index = { healthy: true };
  assert.deepEqual(storybookReady({ index, served: false }), ['Storybook ready', true]);
  assert.deepEqual(storybookReady({ index, served: true }), [
    'Storybook ready · static build',
    true,
  ]);
  assert.deepEqual(storybookReady({ index: { healthy: false }, served: false }), [
    'Storybook',
    false,
  ]);
  assert.deepEqual(rendered([{}, { error: null }]), ['Rendered 2/2', true]);
  assert.deepEqual(rendered([{}, { error: 'timeout' }]), ['Rendered 1/2', false]);
  assert.deepEqual(compared({ results: [{ pass: true }, { pass: false }, { pass: null }] }), [
    'Compared with baselines · 1 match · 2 not matching',
    true,
  ]);
  assert.deepEqual(retried(1, 3, 1), ['Retry 1 · 3 re-rendered · 1 passed', true]);
  assert.deepEqual(wrote({ stories: 40, failed: 0 }), ['Wrote 40 baselines', true]);
  assert.deepEqual(wrote({ stories: 40, failed: 2 }), ['Wrote 38 baselines · 2 failed', false]);
});

test('plain steps: a line at the start, one with the time at the end, `: failed` when it failed', async () => {
  const steps = stepRunner({ format: 'plain' });
  const io = await captured(async () => {
    await steps.run(
      'Rendering',
      async (tick) => {
        tick({ done: 0, total: 2 });
        steps.log('[check] a line of the check');
        tick({ done: 2, total: 2 });
        return [{}, {}];
      },
      (r) => rendered(r)
    );
    const s = steps.step('Comparing with baselines');
    assert.equal(steps.running(), true);
    s.done(...compared({ results: [{ pass: true }] }));
    assert.equal(steps.running(), false);
    await assert.rejects(
      steps.run(
        'Writing the report',
        () => Promise.reject(new Error('boom')),
        () => ['', true]
      ),
      /boom/
    );
    steps.step('Storybook');
    steps.end();
    steps.end();
  });
  assert.deepEqual(
    io.err
      .trimEnd()
      .split('\n')
      .map((l) => l.replace(/\(\d+\.\d s\)$/, '(t)')),
    [
      'Rendering…',
      'Rendered 2/2 (t)',
      'Comparing with baselines…',
      'Compared with baselines · 1 match · 0 not matching (t)',
      'Writing the report…',
      'Writing the report: failed (t)',
      'Storybook…',
      'Storybook: failed (t)',
    ]
  );
  assert.equal(io.out, '[check] a line of the check\n');
  assert.doesNotMatch(io.err + io.out, ANSI);
});

test('json: nothing on stderr, the check’s own lines unchanged', async () => {
  const steps = checkSteps({ format: 'json', con: { ...console } });
  const io = await captured(async () => {
    await steps.run(
      'Rendering',
      async (tick) => (tick({ done: 1, total: 1 }), steps.log('[check] x')),
      () => ['Rendered 1/1', true]
    );
    steps.step('Storybook');
    steps.end();
  });
  assert.equal(io.err, '');
  assert.equal(io.out, '[check] x\n');
});

test("pretty: a line the check prints clears the spinner's line first, and only while a step runs", async () => {
  /** @type {string[]} */
  const said = [];
  const con = {
    log: (/** @type {string} */ m) => said.push(`log ${m}`),
    error: (/** @type {string} */ m) => said.push(`error ${m}`),
    warn: (/** @type {string} */ m) => said.push(`warn ${m}`),
  };
  const steps = checkSteps({ format: 'pretty', con });
  const io = await captured(() => {
    con.log('before');
    const s = steps.step('Rendering');
    con.log('[check] during');
    con.error('[check] mask');
    s.done('Rendered 1/1');
    con.log('after');
  });
  assert.deepEqual(said, ['log before', 'log [check] during', 'error [check] mask', 'log after']);
  // Two clears, one per line printed during the step (the test's stderr is no terminal: no spinner).
  assert.equal(io.err, '\r\x1b[2K\r\x1b[2K');
});
