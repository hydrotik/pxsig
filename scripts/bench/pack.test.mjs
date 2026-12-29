import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { installedEnv, packCommit } from './pack.mjs';

const pj = fileURLToPath(new URL('../../packages/pxsig/package.json', import.meta.url));
/** @param {string} tgz */
const listing = (tgz) =>
  spawnSync('tar', ['-tzf', tgz], { encoding: 'utf8' }).stdout.split(/\r?\n/).filter(Boolean);

test('an installed pxsig finds its engine in its platform package: PXSIG_BIN is dropped', () => {
  assert.deepEqual(installedEnv({ PXSIG_BIN: '/x/pxsig', HOME: '/h' }), { HOME: '/h' });
});

test(
  'the commit packs as a release packs it, with the given engine as the host platform package',
  {
    skip:
      (spawnSync('npm', ['--version'], { shell: process.platform === 'win32' }).status !== 0 &&
        'npm is not on PATH') ||
      // The benchmark runs on Linux and macOS (bench.yml, by hand on a Mac).
      (process.platform === 'win32' && 'the benchmark does not run on Windows'),
  },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'pxsig-bench-pack-test-'));
    const before = readFileSync(pj, 'utf8');
    try {
      const bin = join(dir, 'engine');
      writeFileSync(bin, '#!/bin/sh\necho pxsig 0.0.0\n');
      const { version } = JSON.parse(before);
      const [pxsig, cli, ...rest] = packCommit(dir, { bin });
      assert.deepEqual(rest, []);
      assert.equal(basename(pxsig), `pxsig-${version}.tgz`);
      assert.equal(basename(cli), `pxsig-cli-${process.platform}-${process.arch}-${version}.tgz`);
      const files = listing(pxsig);
      for (const f of ['bin/pxsig.mjs', 'LICENSE', 'dist/dashboard/classic/index.html'])
        assert.ok(files.includes(`package/${f}`), f);
      assert.ok(!files.some((f) => f.startsWith('package/node_modules/')));
      const packed = JSON.parse(
        spawnSync('tar', ['-xzOf', pxsig, 'package/package.json'], { encoding: 'utf8' }).stdout
      );
      assert.equal(packed.scripts, undefined, 'pack-manifest ran on the packed copy');
      // As the published pxsig lists its platform packages.
      assert.deepEqual(packed.optionalDependencies, {
        [`@pxsig/cli-${process.platform}-${process.arch}`]: version,
      });
      assert.ok(listing(cli).includes('package/bin/pxsig'));
      assert.equal(readFileSync(pj, 'utf8'), before, "the checkout's package.json is untouched");
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  }
);
