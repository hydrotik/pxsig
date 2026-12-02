// screens-container.mjs: the check runs in the pinned image, as the caller, on the mounted checkout.
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { dockerArgs, pinnedImage, platformProblem } from './screens-container.mjs';

const repo = new URL('..', import.meta.url);

test('the committed image is pinned by digest', () => {
  assert.match(pinnedImage(repo.pathname), /^ghcr\.io\/hydrotik\/pxsig:.+@sha256:[0-9a-f]{64}$/);
});

test('an image named by tag alone is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'screens-image-'));
  mkdirSync(join(dir, 'docker'));
  writeFileSync(
    join(dir, 'docker', 'screens-image.json'),
    JSON.stringify({ image: 'ghcr.io/hydrotik/pxsig:0.7.0-pw1.58.2' })
  );
  assert.throws(() => pinnedImage(dir), /must be ghcr\.io\/hydrotik\/pxsig:<tag>@sha256/);
});

test('docker run mounts the checkout at its own path and runs screens-check as the caller', () => {
  const a = dockerArgs({
    image: 'img@sha256:x',
    repo: '/w/pxsig',
    user: '1001:118',
    args: ['--only', 'inspector.header'],
  });
  assert.deepEqual(a.slice(a.indexOf('-v'), a.indexOf('-v') + 4), [
    '-v',
    '/w/pxsig:/w/pxsig',
    '-w',
    '/w/pxsig',
  ]);
  assert.deepEqual(a.slice(a.indexOf('--user'), a.indexOf('--user') + 2), ['--user', '1001:118']);
  assert.deepEqual(a.slice(-5), [
    'img@sha256:x',
    'node',
    'scripts/screens-check.mjs',
    '--only',
    'inspector.header',
  ]);
  assert.ok(!dockerArgs({ image: 'i', repo: '/r', user: null, args: [] }).includes('--user'));
  // The live screens' engine, when one is named: passed by value, at the path the container sees.
  const live = dockerArgs({
    image: 'i',
    repo: '/r',
    user: null,
    args: [],
    liveBin: '/r/target/release/pxsig',
  });
  assert.deepEqual(
    live.slice(
      live.indexOf('PXSIG_LIVE_BIN=/r/target/release/pxsig') - 1,
      live.indexOf('PXSIG_LIVE_BIN=/r/target/release/pxsig') + 1
    ),
    ['-e', 'PXSIG_LIVE_BIN=/r/target/release/pxsig']
  );
  assert.ok(
    !dockerArgs({ image: 'i', repo: '/r', user: null, args: [] }).some((x) =>
      x.startsWith('PXSIG_LIVE_BIN')
    )
  );
});

test('the image runs as linux/amd64, the platform CI renders on, on every machine', () => {
  const a = dockerArgs({ image: 'i', repo: '/r', user: null, args: [] });
  assert.deepEqual(a.slice(0, 3), ['run', '--platform', 'linux/amd64']);
});

test('a local copy pulled for another platform stops the run with the command that removes it', () => {
  const inspect = (/** @type {number} */ status, /** @type {string} */ stdout) => () => ({
    status,
    stdout,
  });
  // Not pulled yet (docker run pulls amd64) or already amd64: nothing to say.
  assert.equal(platformProblem('img@sha256:x', inspect(1, '')), null);
  assert.equal(platformProblem('img@sha256:x', inspect(0, 'linux/amd64\n')), null);
  const why = platformProblem('img@sha256:x', inspect(0, 'linux/arm64\n'));
  assert.match(String(why), /linux\/arm64/);
  assert.match(String(why), /docker image rm img@sha256:x/);
});

test('a terminal for the output alone, a terminal with input for --update, none by default', () => {
  const base = { image: 'i', repo: '/r', user: null, args: [] };
  const flags = (/** @type {string[]} */ a) => a.filter((x) => x === '-i' || x === '-t');
  assert.deepEqual(flags(dockerArgs(base)), []);
  assert.deepEqual(flags(dockerArgs({ ...base, tty: true })), ['-t']);
  assert.deepEqual(flags(dockerArgs({ ...base, input: true })), ['-i', '-t']);
  assert.deepEqual(flags(dockerArgs({ ...base, tty: true, input: true })), ['-i', '-t']);
});

test("the host's start time reaches the container for its first line", () => {
  const a = dockerArgs({ image: 'i', repo: '/r', user: null, args: [], startedAt: 1700000000000 });
  assert.deepEqual(a.slice(a.indexOf('PXSIG_SCREENS_STARTED=1700000000000') - 1).slice(0, 2), [
    '-e',
    'PXSIG_SCREENS_STARTED=1700000000000',
  ]);
  assert.ok(
    !dockerArgs({ image: 'i', repo: '/r', user: null, args: [] }).some((x) =>
      x.startsWith('PXSIG_SCREENS_STARTED')
    )
  );
});
