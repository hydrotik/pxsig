/**
 * pack.mjs — the commit as users install it, for the scale benchmark (run.mjs,
 * docs/benchmark.md#what-it-times). It packs pxsig the way release.yml's pack job does, then
 * installs the tarballs into an empty project:
 *
 *   1. `scripts/sync-dashboard-source.mjs` (pxsig's prepack step: the dashboard sources, docs/ui and
 *      LICENSE, all git-ignored) on this checkout;
 *   2. packages/pxsig copied to a staging folder (its own tests left behind, except test/installed),
 *      and `scripts/pack-manifest.mjs` run on the copy, so this checkout's package.json is untouched;
 *   3. this checkout's engine binary made into the host's platform package
 *      (`scripts/make-platform-packages.mjs --only <platform>-<arch>`), where an installed pxsig
 *      finds its engine (rustBinary() in packages/pxsig/src/lib/workspace/peers.mjs);
 *   4. both packed with `npm pack --ignore-scripts` and checked with `pack-manifest.mjs --check`;
 *   5. both installed with `npm install --ignore-scripts` into `<dir>/app`.
 *
 * A checkout without a built dashboard (packages/pxsig/dist/dashboard, which needs the design
 * system) packs the placeholder a release dry run packs. The install fetches pxsig's dependencies
 * from the registry.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyTree } from '../lib/copy-tree.mjs';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const src = join(root, 'packages', 'pxsig');
const exe = process.platform === 'win32' ? 'pxsig.exe' : 'pxsig';

/** This checkout's engine: PXSIG_BIN when set, else its release build. */
export const checkoutEngine = (env = process.env) =>
  env.PXSIG_BIN ? resolve(env.PXSIG_BIN) : join(root, 'target', 'release', exe);

/**
 * The environment for an installed pxsig: without PXSIG_BIN, so it finds the engine in its
 * platform package as a user's install does.
 * @param {NodeJS.ProcessEnv} env
 */
export function installedEnv(env) {
  const out = { ...env };
  delete out.PXSIG_BIN;
  return out;
}

/**
 * @param {string} cmd
 * @param {string[]} args
 * @param {string} cwd
 */
function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    shell: process.platform === 'win32' && cmd === 'npm',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0)
    throw new Error(
      `${cmd} ${args.join(' ')}: exit ${r.status}\n${(r.stderr || r.stdout || r.error?.message || '').slice(-2000)}`
    );
  return r.stdout;
}

const node = (/** @type {string} */ script, /** @type {string[]} */ ...args) =>
  run(process.execPath, [join(root, 'scripts', script), ...args], root);

/**
 * Pack pxsig and its platform package (with `bin` as its engine) into `<dir>/packed`.
 * @param {string} dir  an empty working folder
 * @param {{ bin?: string }} [opts]
 * @returns {string[]} the tarballs, pxsig's first
 */
export function packCommit(dir, { bin = checkoutEngine() } = {}) {
  if (!existsSync(bin)) throw new Error(`no engine binary at ${bin}: run cargo build --release`);
  const version = /** @type {{ version: string }} */ (
    JSON.parse(readFileSync(join(src, 'package.json'), 'utf8'))
  ).version;
  node('sync-dashboard-source.mjs');
  const stage = join(dir, 'stage', 'pxsig');
  // As pack-manifest.test.mjs prepares it: no node_modules, and of its tests only test/installed.
  copyTree(src, stage, {
    filter: (p) => {
      const segs = relative(src, p).split(/[\\/]/);
      if (segs.includes('node_modules')) return false;
      return segs[0] !== 'test' || segs.length === 1 || segs[1] === 'installed';
    },
  });
  const classic = join(stage, 'dist', 'dashboard', 'classic');
  if (!existsSync(join(classic, 'index.html'))) {
    // release.yml's dry run without a dashboard source packs the same placeholder.
    mkdirSync(classic, { recursive: true });
    writeFileSync(
      join(classic, 'index.html'),
      '<!doctype html><title>pxsig</title><p>Placeholder dashboard from the benchmark.</p>\n'
    );
  }
  node('pack-manifest.mjs', stage);
  const id = `${process.platform}-${process.arch}`;
  const artifacts = join(dir, 'artifacts');
  copyTree(bin, join(artifacts, `pxsig-${id}`, exe));
  const cli = join(dir, 'cli');
  node(
    'make-platform-packages.mjs',
    '--version',
    version,
    '--artifacts',
    artifacts,
    '--out',
    cli,
    '--only',
    id
  );
  const out = join(dir, 'packed');
  mkdirSync(out, { recursive: true });
  for (const pkg of [stage, join(cli, `cli-${id}`)])
    run('npm', ['pack', '--ignore-scripts', '--silent', '--pack-destination', out], pkg);
  const tgz = readdirSync(out)
    .filter((f) => f.endsWith('.tgz'))
    .sort((a, b) => Number(b === `pxsig-${version}.tgz`) - Number(a === `pxsig-${version}.tgz`))
    .map((f) => join(out, f));
  node('pack-manifest.mjs', '--check', ...tgz);
  return tgz;
}

/**
 * Install the tarballs into `<dir>/app`, as a user's project installs pxsig.
 * @param {string} dir
 * @param {string[]} tgz
 * @returns {string} the installed pxsig's package folder
 */
export function installPacked(dir, tgz) {
  const app = join(dir, 'app');
  mkdirSync(app, { recursive: true });
  writeFileSync(
    join(app, 'package.json'),
    `${JSON.stringify({ name: 'pxsig-bench-app', private: true }, null, 2)}\n`
  );
  run('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', ...tgz], app);
  return join(app, 'node_modules', 'pxsig');
}

/**
 * Pack and install the commit in `dir`.
 * @param {string} dir
 * @param {{ bin?: string }} [opts]
 */
export const packedInstall = (dir, opts) => installPacked(dir, packCommit(dir, opts));
