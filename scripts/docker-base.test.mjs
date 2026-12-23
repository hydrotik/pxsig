/**
 * The container image's base is pinned by digest (docs/container.md#base-image): docker/Dockerfile
 * names it with a digest, docker/base-images.json has one for every Playwright version the image
 * is built for, and every docker build in the image workflow passes it.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const read = (/** @type {string} */ f) => readFileSync(`${repo}${f}`, 'utf8');

const DIGEST = /^sha256:[0-9a-f]{64}$/;

test('every FROM line in docker/Dockerfile names its image with a digest', () => {
  const froms = read('docker/Dockerfile')
    .split('\n')
    .filter((l) => /^FROM\s/i.test(l));
  assert.ok(froms.length > 0, 'docker/Dockerfile has no FROM line');
  for (const line of froms) {
    const ref = line.split(/\s+/)[1];
    const at = ref.lastIndexOf('@');
    assert.ok(at > 0, `no digest: ${line}`);
    const digest = ref.slice(at + 1);
    assert.ok(DIGEST.test(digest) || digest === '${BASE_DIGEST}', `not a digest: ${line}`);
  }
});

test('docker/base-images.json has a digest for every Playwright version the image is built for', () => {
  const pins = JSON.parse(read('docker/base-images.json'))['mcr.microsoft.com/playwright'];
  const { versions } = JSON.parse(read('packages/pxsig/src/lib/playwright-versions.json'));
  for (const v of versions) assert.match(pins[v] ?? '', DIGEST, `Playwright ${v}`);
});

test('every docker build in the image workflow passes BASE_DIGEST', () => {
  const wf = read('.github/workflows/image.yml');
  const runs = wf.match(/docker build [^\n]*/g) ?? [];
  assert.ok(runs.length > 0, 'no docker build found');
  for (const r of runs) assert.match(r, /"\$\{args\[@\]\}"/, `does not use the args below: ${r}`);
  const builds = wf.match(/args=\(-f docker\/Dockerfile[^\n]*/g) ?? [];
  assert.ok(builds.length > 0, 'no build of docker/Dockerfile found');
  for (const b of builds) assert.match(b, /--build-arg "BASE_DIGEST=\$\w+"/, b);
});
