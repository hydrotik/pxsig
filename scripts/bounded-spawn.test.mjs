// test-layer: process — what is checked is how the harness's wait ends when a child hangs or is killed, which only a real child process does
/**
 * bounded-spawn.test.mjs — a child the test harnesses start (scripts/lib/bounded-spawn.mjs) that
 * hangs is killed at its deadline and throws, instead of holding the run; one ended by a signal
 * throws; an exit status is returned for the caller to judge.
 *
 *   node --test scripts/bounded-spawn.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHILD_MS, spawnBounded } from './lib/bounded-spawn.mjs';

const node = (/** @type {string} */ code) => ['-e', code];

test('the default deadline is 20 minutes', () => assert.equal(CHILD_MS, 20 * 60_000));

test('an exit status is returned, with the output', () => {
  const r = spawnBounded(process.execPath, node('process.stdout.write("out"); process.exit(3)'));
  assert.equal(r.status, 3);
  assert.equal(r.stdout, 'out');
});

test('a child still running at the deadline is killed and throws', () => {
  const t = performance.now();
  assert.throws(
    () => spawnBounded(process.execPath, node('setInterval(() => {}, 1 << 30)'), { timeout: 300 }),
    /: still running after 0\.3 s, killed\n/
  );
  assert.ok(performance.now() - t < 10_000);
});

test(
  'a child ended by a signal throws',
  { skip: process.platform === 'win32' && 'Windows has no signals' },
  () => {
    assert.throws(
      () => spawnBounded(process.execPath, node('process.kill(process.pid, "SIGKILL")')),
      /: ended by SIGKILL\n/
    );
  }
);

test('a child that cannot start throws', () => {
  assert.throws(() => spawnBounded('pxsig-no-such-program', []), /ENOENT/);
});
