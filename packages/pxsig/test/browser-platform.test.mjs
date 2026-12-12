/**
 * browser-platform.test.mjs — `pxsig browser start --platform` and `capture.browserPlatform`
 * (docs/container.md#architecture): the value is checked, passed to `docker run --platform` and
 * recorded; without it nothing changes, and an arm64 machine is told how to render as CI does. A
 * local copy of the image for another platform names `docker image rm`. `env-mismatch` names the
 * opt-in when only the CPU architecture differs. Against a stand-in docker.
 *
 *   node --test packages/pxsig/test/browser-platform.test.mjs
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { test } from 'node:test';
import { browserCommand, browserPlatform, PLATFORMS } from '../src/browser.mjs';
import { archHint, envProblems } from '../src/lib/integrity/problems.mjs';
import { DEFAULTS } from '../src/lib/workspace/layers.mjs';
import { browserFile } from '../src/lib/workspace.mjs';
import { tempDir } from './fixture.mjs';
/** @import { Project } from '../src/types.js' */

const IMAGE = 'ghcr.io/hydrotik/pxsig:0.7.8-pw1.58.2';

/**
 * A stand-in for the docker CLI: answers by the first argument, records every call. `runStatus`:
 * the exit of `docker run`; `local`: what `image inspect --format {{.Os}}/{{.Architecture}}` says.
 * @param {{ runStatus?: number, local?: string | null }} [o]
 */
function fakeDocker({ runStatus = 0, local = null } = {}) {
  /** @type {string[][]} */
  const calls = [];
  let up = false;
  /** @param {string[]} args */
  const docker = (args) => {
    calls.push(args);
    const ok = (/** @type {string} */ stdout = '') => ({ status: 0, stdout, stderr: '' });
    const [cmd] = args;
    if (cmd === 'version') return ok('27.3.1\n');
    if (cmd === 'run')
      return runStatus === 0
        ? ((up = true), ok('c0ffee\n'))
        : { status: runStatus, stdout: '', stderr: '' };
    if (cmd === 'logs') return ok('Listening on ws://0.0.0.0:3000/\n');
    if (cmd === 'inspect') return ok(`${up}\n`);
    if (cmd === 'image' && args.includes('{{.Os}}/{{.Architecture}}'))
      return local ? ok(`${local}\n`) : { status: 1, stdout: '', stderr: 'No such image\n' };
    if (cmd === 'image') return ok(`${JSON.stringify([`${IMAGE}@sha256:feed`])}|{}\n`);
    return ok();
  };
  return { docker, calls };
}

/** @param {unknown} browserPlatform */
const project = (browserPlatform) =>
  /** @type {Project} */ (/** @type {unknown} */ ({ config: { capture: { browserPlatform } } }));

/** @param {string[][]} calls */
const runArgs = (calls) => /** @type {string[]} */ (calls.find((a) => a[0] === 'run'));

test('--platform and capture.browserPlatform: the two image variants, the flag first, anything else names them', () => {
  assert.deepEqual(PLATFORMS, ['linux/amd64', 'linux/arm64']);
  assert.equal(browserPlatform({}, null), null, 'unset: Docker picks');
  assert.equal(browserPlatform({}, project(null)), null);
  assert.equal(browserPlatform({ platform: 'linux/amd64' }, null), 'linux/amd64');
  assert.equal(browserPlatform({}, project('linux/arm64')), 'linux/arm64');
  assert.equal(
    browserPlatform({ platform: 'linux/amd64' }, project('linux/arm64')),
    'linux/amd64',
    'the flag wins'
  );
  assert.throws(
    () => browserPlatform({ platform: 'amd64' }, null),
    (/** @type {Error & { exit?: number }} */ e) =>
      e.exit === 2 &&
      /--platform must be linux\/amd64 or linux\/arm64 \(got "amd64"\)/.test(e.message)
  );
  assert.throws(() => browserPlatform({ platform: true }, null), /got no value/);
  assert.throws(
    () => browserPlatform({}, project('linux/386')),
    /capture\.browserPlatform must be linux\/amd64 or linux\/arm64 \(got "linux\/386"\)/
  );
  assert.equal(DEFAULTS.capture.browserPlatform, null, 'the built-in default: off');
  const schema = JSON.parse(
    readFileSync(new URL('../schema/project.json', import.meta.url), 'utf8')
  );
  assert.deepEqual(schema.properties.capture.properties.browserPlatform.enum, [...PLATFORMS, null]);
});

test('start --platform passes docker run --platform and records it; without it, no --platform and the arm64 note', async () => {
  const root = tempDir('ws');
  const d = fakeDocker();
  const r = await browserCommand({
    sub: 'start',
    flags: { image: IMAGE, platform: 'linux/amd64' },
    root,
    docker: d.docker,
    arch: 'arm64',
  });
  assert.equal(r.exit, 0);
  const run = runArgs(d.calls);
  assert.deepEqual(run.slice(run.indexOf('--platform'), run.indexOf('--platform') + 2), [
    '--platform',
    'linux/amd64',
  ]);
  assert.ok(
    run.indexOf('--platform') < run.indexOf(IMAGE),
    'a docker run option, before the image'
  );
  assert.equal(JSON.parse(readFileSync(browserFile(root), 'utf8')).platform, 'linux/amd64');
  // No temp file is left behind.
  assert.deepEqual(readdirSync(dirname(browserFile(root))), ['browser.json']);
  assert.ok(!JSON.stringify(r.blocks).includes('natively'), 'asked for amd64: no note');

  // Running with amd64: starting it as Docker's default is another container.
  await assert.rejects(
    browserCommand({ sub: 'start', flags: { image: IMAGE }, root, docker: d.docker }),
    /already running .*browser stop/
  );
  const st = await browserCommand({ sub: 'status', root, docker: d.docker });
  assert.ok(JSON.stringify(st.blocks).includes('linux/amd64'), 'status shows the platform');
  await browserCommand({ sub: 'stop', root, docker: d.docker });

  for (const arch of ['arm64', 'x64']) {
    const root2 = tempDir('ws');
    const d2 = fakeDocker();
    const r2 = await browserCommand({
      sub: 'start',
      flags: { image: IMAGE },
      root: root2,
      docker: d2.docker,
      arch,
    });
    assert.ok(!runArgs(d2.calls).includes('--platform'), 'unset: docker run as before');
    assert.equal(JSON.parse(readFileSync(browserFile(root2), 'utf8')).platform, null);
    assert.equal(
      JSON.stringify(r2.blocks).includes('--platform linux/amd64'),
      arch === 'arm64',
      `the note only on an arm64 machine (${arch})`
    );
    assert.ok(
      !d2.calls.some((a) => a.includes('{{.Os}}/{{.Architecture}}')),
      'no platform probe without --platform'
    );
  }
});

test('start --platform with a local copy of the image for another platform: the error names docker image rm', async () => {
  const root = tempDir('ws');
  await assert.rejects(
    browserCommand({
      sub: 'start',
      flags: { image: IMAGE, platform: 'linux/amd64' },
      root,
      docker: fakeDocker({ runStatus: 125, local: 'linux/arm64' }).docker,
    }),
    (/** @type {Error & { exit?: number }} */ e) =>
      e.exit === 2 &&
      e.message.includes('exit 125') &&
      e.message.includes('linux/arm64') &&
      e.message.includes(`\`docker image rm ${IMAGE}\``)
  );
  // The copy is the platform asked for: docker's own failure, as before.
  await assert.rejects(
    browserCommand({
      sub: 'start',
      flags: { image: IMAGE, platform: 'linux/amd64' },
      root,
      docker: fakeDocker({ runStatus: 125, local: 'linux/amd64' }).docker,
    }),
    (/** @type {Error} */ e) =>
      /docker run .* failed/.test(e.message) && !/image rm/.test(e.message)
  );
  await assert.rejects(
    browserCommand({
      sub: 'start',
      flags: { image: IMAGE, platform: 'arm' },
      root,
      docker: fakeDocker().docker,
    }),
    /--platform must be linux\/amd64 or linux\/arm64/
  );
});

test('env-mismatch names --platform when only the CPU architecture differs on the same OS', () => {
  assert.match(archHint(['os.arch x64→arm64']), /--platform linux\/amd64/);
  assert.match(archHint(['fonts.probe: Inter', 'os.arch arm64→x64']), /--platform linux\/arm64/);
  assert.equal(archHint(['os.platform linux→darwin', 'os.arch x64→arm64']), '', 'another OS');
  assert.equal(archHint(['browser.version 140→141']), '');
  assert.equal(archHint(undefined), '');
  const [p] = envProblems(
    /** @type {any} */ ({ summary: { envMismatch: 2, envFields: ['os.arch x64→arm64'] } }),
    /** @type {any} */ ({})
  );
  assert.equal(p.code, 'env-mismatch');
  assert.match(
    p.reason,
    /x64 baselines, arm64 renders.*pxsig browser start --platform linux\/amd64/
  );
});
