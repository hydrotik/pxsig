// lib/screens-progress.mjs: the steps of `pnpm screens:check`, as text, in process.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  headerLine,
  rendered,
  screenDetail,
  screenSteps,
  stability,
  startedLine,
  STARTED_ENV,
  stepFormat,
} from './lib/screens-progress.mjs';

const image = 'ghcr.io/hydrotik/pxsig:0.7.0-pw1.58.2@sha256:' + '0'.repeat(64);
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

test('pretty only on a terminal outside CI', () => {
  assert.equal(stepFormat({}, true), 'pretty');
  assert.equal(stepFormat({}, false), 'plain');
  assert.equal(stepFormat({ CI: 'true' }, true), 'plain');
});

test('the header names the image by its tag and the platform it runs as', () => {
  assert.equal(
    headerLine('plain', image, 'linux/amd64'),
    'pxsig screens · container ghcr.io/hydrotik/pxsig:0.7.0-pw1.58.2 (linux/amd64)'
  );
});

test("the container's start is a finished step, timed from the host", () => {
  assert.equal(startedLine('plain', 2140), 'Container started (2.1 s)');
  assert.equal(startedLine('plain', -5), 'Container started (0.0 s)', 'clocks a little apart');
  // oxlint-disable-next-line no-control-regex -- the colours off, the layout left
  const pretty = startedLine('pretty', 2140).replace(/\x1b\[\d+m/g, '');
  assert.equal(pretty, `✓ ${'Container started'.padEnd(72)}   2.1 s`);
});

test('a rendering step names the screen it is on, and ends with what rendered', () => {
  assert.equal(screenDetail({ done: 0, total: 40 }), undefined);
  assert.equal(
    screenDetail({ done: 3, total: 40, feature: 'shell.top-bar', index: 2, theme: 'light' }),
    'shell.top-bar 3 · light'
  );
  assert.deepEqual(rendered('Rendered', [{ rendered: true }, { rendered: true }]), [
    'Rendered 2/2',
    true,
  ]);
  assert.deepEqual(rendered('Live screens', [{ rendered: true }, { rendered: false }]), [
    'Live screens 1/2',
    false,
  ]);
});

test('the stability pass ends identical, or with how many screens differ', () => {
  const count = { done: 40, total: 40 };
  const v = { failed: [], allowed: [], problems: [] };
  assert.deepEqual(stability(v, count), ['Stability pass 40/40 · identical', true]);
  assert.deepEqual(stability({ ...v, allowed: [1] }, count), [
    'Stability pass 40/40 · 1 differ',
    true,
  ]);
  assert.deepEqual(stability({ failed: [1, 2], allowed: [], problems: ['x', 'y'] }, count), [
    'Stability pass 40/40 · 2 differ',
    false,
  ]);
});

test('plain steps: a line at the start, one with the time at the end, logs on stdout', async () => {
  const steps = screenSteps({
    format: 'plain',
    e: { [STARTED_ENV]: '1000' },
    now: () => 3100,
  });
  const io = await captured(async () => {
    steps.started();
    await steps.run(
      'Rendering',
      async (screen) => {
        screen({ done: 0, total: 2 });
        steps.log('[dashboard] checking 2 screens');
        screen({ done: 2, total: 2, feature: 'inspector.header', index: 0, theme: 'dark' });
        return [{ rendered: true }, { rendered: true }];
      },
      (r) => rendered('Rendered', r)
    );
    await assert.rejects(
      steps.run(
        'Live screens',
        () => Promise.reject(new Error('boom')),
        () => ['', true]
      ),
      /boom/
    );
  });
  const lines = io.err.trimEnd().split('\n');
  assert.equal(lines[0], 'Container started (2.1 s)');
  assert.equal(lines[1], 'Rendering…');
  assert.match(lines[2], /^Rendered 2\/2 \(\d+\.\d s\)$/);
  assert.equal(lines[3], 'Live screens…');
  assert.match(lines[4], /^Live screens: failed \(\d+\.\d s\)$/, 'a step that throws ends failed');
  assert.equal(io.out, '[dashboard] checking 2 screens\n');
  assert.doesNotMatch(io.err + io.out, ANSI);
});

test('no start time from the host: no container line', async () => {
  const io = await captured(() => screenSteps({ format: 'plain', e: {} }).started());
  assert.equal(io.err, '');
});
