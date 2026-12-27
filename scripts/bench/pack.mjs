/**
 * pack.mjs — the commit as users install it, for the scale benchmark (run.mjs,
 * docs/benchmark.md#what-it-times): packed as release.yml's pack job packs it
 * (scripts/pack-release.mjs, from copies so this checkout's packages are untouched), with this
 * checkout's engine binary as the host's platform package, where an installed pxsig finds its
 * engine (rustBinary() in packages/pxsig/src/lib/workspace/peers.mjs); then pxsig and that
 * platform package installed with `npm install --ignore-scripts` into `<dir>/app`.
 *
 * A checkout without a built dashboard (packages/pxsig/dist/dashboard, which needs the design
 * system) packs a placeholder like a release dry run's, with an assets/ folder for `pxsig report`. The install fetches pxsig's dependencies
 * from the registry.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rustBinary } from '../../packages/pxsig/src/lib/workspace/peers.mjs';
import { copyTree } from '../lib/copy-tree.mjs';
import { npmCli, packRelease } from '../pack-release.mjs';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const exe = process.platform === 'win32' ? 'pxsig.exe' : 'pxsig';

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
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0)
    throw new Error(
      `${cmd} ${args.join(' ')}: exit ${r.status}\n${(r.stderr || r.stdout || r.error?.message || '').slice(-2000)}`
    );
  return r.stdout;
}

/**
 * Pack pxsig and its platform package (with `bin` as its engine) into `<dir>/packed`.
 * @param {string} dir  an empty working folder
 * @param {{ bin?: string }} [opts]
 * @returns {string[]} the tarballs, pxsig's first
 */
export function packCommit(dir, { bin = rustBinary() } = {}) {
  if (!existsSync(bin)) throw new Error(`no engine binary at ${bin}: run cargo build --release`);
  const id = `${process.platform}-${process.arch}`;
  const artifacts = join(dir, 'artifacts');
  copyTree(bin, join(artifacts, `pxsig-${id}`, exe));
  const { pxsig, cli } = packRelease({
    version: /** @type {{ version: string }} */ (
      JSON.parse(readFileSync(join(root, 'packages', 'pxsig', 'package.json'), 'utf8'))
    ).version,
    artifacts,
    cliDist: join(dir, 'cli'),
    out: join(dir, 'packed'),
    stage: join(dir, 'stage'),
    only: id,
    placeholder: true,
  });
  return [pxsig, ...cli];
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
  run(
    process.execPath,
    [npmCli(), 'install', '--no-audit', '--no-fund', '--ignore-scripts', ...tgz],
    app
  );
  return join(app, 'node_modules', 'pxsig');
}

/**
 * Pack and install the commit in `dir`.
 * @param {string} dir
 * @param {{ bin?: string }} [opts]
 */
export const packedInstall = (dir, opts) => installPacked(dir, packCommit(dir, opts));
