#!/usr/bin/env node
/**
 * pack-release.mjs — the npm tarballs a release publishes, packed one way for the release workflow
 * (release.yml, pack job), the install smoke test (install-smoke.mjs) and the scale benchmark
 * (bench/pack.mjs):
 *
 *   node scripts/pack-release.mjs --version <x.y.z> --artifacts <dir> --cli-dist <dir> --out <dir>
 *     [--stage <dir>] [--only <platform-arch,...>] [--publint <publint's cli.js>]
 *
 *   1. `scripts/sync-dashboard-source.mjs`, pxsig's prepack step (the dashboard sources, docs/ui
 *      and LICENSE into packages/pxsig);
 *   2. with --stage, packages/pxsig and packages/storybook-addon copied there (no node_modules, and
 *      of their tests only test/installed, which `files` ships), so the edits below leave this
 *      checkout's packages untouched; without it they are packed in place, as the release packs its
 *      own checkout;
 *   3. `scripts/make-platform-packages.mjs` into --cli-dist (`--only` passed on), with
 *      `--write-optional-deps` on pxsig's package.json: its version, and an optionalDependency on
 *      every platform package made;
 *   4. `scripts/pack-manifest.mjs` on pxsig and the addon (no `scripts` or `devDependencies`, the
 *      root LICENSE, READMEs with pinned links);
 *   5. `npm pack --ignore-scripts` for every platform package, pxsig and the addon into --out, each
 *      tarball checked to be there under its expected name;
 *   6. `pack-manifest.mjs --check` on those tarballs, and with --publint, publint
 *      (`--level warning --strict`) on pxsig's and the addon's.
 *
 * npm is run as npm-cli.js next to this Node, never through a shell (`npm` is a .cmd shim on
 * Windows). Prints the tarballs' names. Exit 1 on a failure, 2 on a usage error.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyTree } from './lib/copy-tree.mjs';
import { flags } from './lib/flags.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));

/**
 * A package's files as a pack copies them: no node_modules, and of its tests only test/installed
 * (the self-test it ships). A filter for copyTree, given the package's own folder.
 * @param {string} src
 * @returns {(p: string) => boolean}
 */
export const stageFilter = (src) => (p) => {
  const segs = relative(src, p).split(/[\\/]/);
  if (segs.includes('node_modules')) return false;
  return segs[0] !== 'test' || segs.length === 1 || segs[1] === 'installed';
};

/**
 * npm's own entry point, to run with this Node.
 * @returns {string}
 */
export function npmCli() {
  const here = dirname(process.execPath);
  const found = [
    process.env.npm_execpath,
    join(here, 'node_modules', 'npm', 'bin', 'npm-cli.js'), // Windows
    join(here, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'), // macOS, Linux
  ].find((f) => f && basename(f) === 'npm-cli.js' && existsSync(f));
  if (!found) throw new Error(`npm-cli.js not found next to ${process.execPath}`);
  return found;
}

/**
 * Run a program without a shell; throw on a non-zero exit.
 * @param {string} cmd
 * @param {string[]} args
 * @param {string} [cwd]
 * @returns {string} its stdout
 */
function run(cmd, args, cwd = repo) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0)
    throw new Error(
      `${basename(cmd)} ${args.join(' ')}: ${r.error?.message ?? `exit ${r.status}`}\n${`${r.stdout}\n${r.stderr}`.trim().slice(-2000)}`
    );
  return r.stdout;
}
const script = (/** @type {string} */ name, /** @type {string[]} */ args, cwd = repo) =>
  run(process.execPath, [join(repo, 'scripts', name), ...args], cwd);

/** @param {string} dir */
const versionOf = (dir) =>
  /** @type {{ version: string }} */ (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')))
    .version;

/**
 * Pack every package a release publishes.
 * @param {object} o
 * @param {string} o.version pxsig's and the platform packages' version
 * @param {string} o.artifacts the engines, as `<artifacts>/pxsig-<platform>-<arch>/pxsig[.exe]`
 * @param {string} o.cliDist where the platform packages are made
 * @param {string} o.out where the tarballs go
 * @param {string | null} [o.stage] copy pxsig and the addon here and pack the copies
 * @param {string | null} [o.only] the platforms, `make-platform-packages.mjs --only`
 * @param {string | null} [o.publint] publint's CLI (a .js file run with this Node)
 * @param {boolean} [o.placeholder] with `stage`, a pxsig with no built dashboard gets a
 *   placeholder dist/dashboard/classic/ (an index.html, as a release dry run without a dashboard
 *   source packs, and an assets/ folder with one stylesheet)
 * @returns {{ pxsig: string, cli: string[], addon: string, dirs: { pxsig: string, addon: string } }}
 *   the tarballs' paths and the package folders packed
 */
export function packRelease({
  version,
  artifacts,
  cliDist,
  out,
  stage = null,
  only = null,
  publint = null,
  placeholder = false,
}) {
  script('sync-dashboard-source.mjs', []);
  const dirs = {
    pxsig: join(repo, 'packages', 'pxsig'),
    addon: join(repo, 'packages', 'storybook-addon'),
  };
  if (stage)
    for (const k of /** @type {const} */ (['pxsig', 'addon'])) {
      const to = join(stage, basename(dirs[k]));
      copyTree(dirs[k], to, { filter: stageFilter(dirs[k]) });
      dirs[k] = to;
    }
  const classic = join(dirs.pxsig, 'dist', 'dashboard', 'classic');
  if (stage && placeholder && !existsSync(join(classic, 'index.html'))) {
    mkdirSync(classic, { recursive: true });
    writeFileSync(
      join(classic, 'index.html'),
      '<!doctype html><title>pxsig</title><p>Placeholder dashboard: no dashboard was built.</p>\n'
    );
    // `pxsig report` copies the build's assets/ folder.
    mkdirSync(join(classic, 'assets'));
    writeFileSync(join(classic, 'assets', 'placeholder.css'), '/* placeholder dashboard */\n');
  }
  script('make-platform-packages.mjs', [
    '--version',
    version,
    '--artifacts',
    artifacts,
    '--out',
    cliDist,
    ...(only ? ['--only', only] : []),
    '--write-optional-deps',
    join(dirs.pxsig, 'package.json'),
  ]);
  script('pack-manifest.mjs', [dirs.pxsig, dirs.addon]);
  const clis = readdirSync(cliDist)
    .filter((d) => d.startsWith('cli-'))
    .sort();
  mkdirSync(out, { recursive: true });
  const npm = npmCli();
  /** @type {[string, string][]} */
  const packs = [
    [dirs.pxsig, `pxsig-${version}.tgz`],
    ...clis.map(
      (d) => /** @type {[string, string]} */ ([join(cliDist, d), `pxsig-${d}-${version}.tgz`])
    ),
    [dirs.addon, `pxsig-storybook-addon-${versionOf(dirs.addon)}.tgz`],
  ];
  for (const [dir, tgz] of packs) {
    run(
      process.execPath,
      [npm, 'pack', '--ignore-scripts', '--pack-destination', resolve(out)],
      dir
    );
    if (!existsSync(join(out, tgz))) throw new Error(`npm pack in ${dir} did not write ${tgz}`);
  }
  const names = packs.map(([, tgz]) => tgz);
  // Relative names: GNU tar (Git for Windows) reads "C:\…" as a remote host.
  script('pack-manifest.mjs', ['--check', ...names], out);
  const [pxsig, ...rest] = names.map((f) => join(out, f));
  const addon = /** @type {string} */ (rest.pop());
  if (publint)
    for (const f of [pxsig, addon])
      run(process.execPath, [publint, 'run', f, '--level', 'warning', '--strict']);
  return { pxsig, cli: rest, addon, dirs };
}

const USAGE = `usage: node scripts/pack-release.mjs --version <x.y.z> --artifacts <dir> --cli-dist <dir> --out <dir>
         [--stage <dir>] [--only <platform-arch,...>] [--publint <publint's cli.js>]`;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values: o } = flags(
    process.argv.slice(2),
    {
      version: { type: 'string' },
      artifacts: { type: 'string' },
      'cli-dist': { type: 'string' },
      out: { type: 'string' },
      stage: { type: 'string' },
      only: { type: 'string' },
      publint: { type: 'string' },
    },
    USAGE
  );
  if (!o.version || !o.artifacts || !o['cli-dist'] || !o.out) {
    console.error(
      `[pack-release] --version, --artifacts, --cli-dist and --out are required\n${USAGE}`
    );
    process.exit(2);
  }
  try {
    const r = packRelease({
      version: o.version,
      artifacts: resolve(o.artifacts),
      cliDist: resolve(o['cli-dist']),
      out: resolve(o.out),
      stage: o.stage ? resolve(o.stage) : null,
      only: o.only ?? null,
      publint: o.publint ? resolve(o.publint) : null,
    });
    for (const f of [r.pxsig, ...r.cli, r.addon]) console.log(`[pack-release] ${basename(f)}`);
  } catch (e) {
    console.error(`[pack-release] ${/** @type {Error} */ (e).message}`);
    process.exit(1);
  }
}
