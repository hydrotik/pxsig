#!/usr/bin/env node
/**
 * install-smoke.mjs — pxsig installed the way a user installs it: from the packed tarballs, with
 * the engine coming from the platform package and no PXSIG_BIN.
 *
 *   node scripts/install-smoke.mjs [--engine <pxsig binary>] [--keep]
 *
 * 1. The release's pack (scripts/pack-release.mjs, as release.yml's pack job runs it), for this
 *    machine only: `@pxsig/cli-<platform>-<arch>` at version 0.0.0-ci from the engine, pxsig and
 *    the Storybook addon, publint included. pxsig and the addon are packed from copies, so the
 *    package.json edits the release makes in its checkout never touch these.
 * 2. In an empty folder whose path has a space: `npm install <pxsig.tgz> <cli-*.tgz> <addon.tgz>`
 *    (Playwright at the version this checkout tests with, so the installed Chromium matches);
 *    React analysis's packages (babel-plugin-react-compiler, @babel/core) are not installed. Each
 *    installed package's own self-test runs there (`node --test`: the platform package's
 *    test/binary.test.js, pxsig's and the addon's test/installed/). Then
 *    `npm exec -- pxsig --version`: the CLI is 0.0.0-ci and its engine resolves.
 * 3. `PXSIG_DEBUG=spawn npm exec -- pxsig doctor --ci` on a one-story project: every `[spawn]` line
 *    names node, git or the engine in that platform package, and the engine is among them.
 *
 * --engine defaults to PXSIG_BIN, else target/release/pxsig[.exe] (where CI downloads the build). --keep leaves
 * the temp folder. Needs npm (found next to this Node, never through a shell) and network access
 * for the install. Exit 1 on a failure, 2 on a usage error.
 */
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rustBinary } from '../packages/pxsig/src/lib/workspace/peers.mjs';
import { png as pngOf } from './lib/png.mjs';
import { npmCli, packRelease } from './pack-release.mjs';

/** @import { SpawnSyncReturns } from 'node:child_process' */
/** @typedef {{ cwd?: string, env?: NodeJS.ProcessEnv, must?: boolean }} RunOpts */

const repo = fileURLToPath(new URL('..', import.meta.url));
const id = `${process.platform}-${process.arch}`;
const exe = process.platform === 'win32' ? 'pxsig.exe' : 'pxsig';
const VERSION = '0.0.0-ci';

/** @param {string} m */
const log = (m) => console.log(`[install-smoke] ${m}`);
/**
 * @param {string} m
 * @returns {never}
 */
function fail(m) {
  console.error(`[install-smoke] FAIL ${m}`);
  process.exit(1);
}

let engine = rustBinary();
let keep = false;
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--keep') keep = true;
  else if (argv[i] === '--engine' && argv[i + 1]) engine = resolve(argv[++i]);
  else {
    console.error(
      `[install-smoke] unknown argument: ${argv[i]}\nusage: node scripts/install-smoke.mjs [--engine <pxsig binary>] [--keep]`
    );
    process.exit(2);
  }
}
if (!existsSync(engine)) fail(`no engine at ${engine} (cargo build --release, or --engine)`);

let npm = '';
try {
  npm = npmCli();
} catch (e) {
  fail(/** @type {Error} */ (e).message);
}
/** publint's CLI, from this checkout's dev dependencies: the release runs it on its tarballs. */
function publintCli() {
  const dir = join(repo, 'node_modules', 'publint');
  if (!existsSync(join(dir, 'package.json')))
    fail(`publint is not installed (${dir}): pnpm install`);
  // publint's package.json: `bin` maps its command to its CLI file.
  const { bin } = /** @type {{ bin: Record<string, string> }} */ (
    JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  );
  return join(dir, bin.publint);
}

/**
 * Run a program without a shell; fail on a non-zero exit unless `must` is false.
 * @param {string} cmd
 * @param {string[]} args
 * @param {RunOpts} [opts]
 * @returns {SpawnSyncReturns<string>}
 */
function run(cmd, args, { cwd = repo, env = process.env, must = true } = {}) {
  const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) fail(`${cmd} ${args.join(' ')}: ${r.error.message}`);
  if (must && r.status !== 0)
    fail(`${basename(cmd)} ${args.join(' ')} → exit ${r.status}\n${r.stdout}\n${r.stderr}`);
  return r;
}
/**
 * @param {string[]} args
 * @param {RunOpts} [opts]
 */
const runNpm = (args, opts) => run(process.execPath, [npm, ...args], opts);

// On the runner's work drive on Windows (as examples-test.mjs), with a space in every path below.
const tmp = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'pxsig smoke-'));
log(`${id}, engine ${engine}, in ${tmp}`);
try {
  // --- 1. Build and pack, as the release does --------------------------------------------------
  const artifacts = join(tmp, 'artifacts');
  mkdirSync(join(artifacts, `pxsig-${id}`), { recursive: true });
  copyFileSync(engine, join(artifacts, `pxsig-${id}`, exe));
  const packed = join(tmp, 'packed');
  /** @type {string[]} */
  let expected = [];
  try {
    const r = packRelease({
      version: VERSION,
      artifacts,
      cliDist: join(tmp, 'stage', 'cli-dist'),
      out: packed,
      stage: join(tmp, 'stage'),
      only: id,
      publint: publintCli(),
    });
    expected = [r.pxsig, ...r.cli, r.addon].map((f) => basename(f));
  } catch (e) {
    fail(/** @type {Error} */ (e).message);
  }
  log(`packed ${expected.join(', ')}`);

  // --- 2. Install into an empty project ----------------------------------------------------------
  const project = join(tmp, 'my project');
  mkdirSync(project);
  writeFileSync(
    join(project, 'package.json'),
    `${JSON.stringify({ name: 'pxsig-smoke', private: true, version: '1.0.0' }, null, 2)}\n`
  );
  // A peer dependency: pinned to the version this checkout tests with (its Chromium is installed).
  const playwright = /** @type {{ version: string }} */ (
    JSON.parse(
      readFileSync(
        createRequire(join(repo, 'packages', 'pxsig', 'package.json')).resolve(
          'playwright/package.json'
        ),
        'utf8'
      )
    )
  ).version;
  runNpm(
    [
      'install',
      '--no-audit',
      '--no-fund',
      ...expected.map((f) => join(packed, f)),
      `playwright@${playwright}`,
    ],
    { cwd: project }
  );
  const installed = join(project, 'node_modules', '@pxsig', `cli-${id}`, 'bin', exe);
  if (!existsSync(installed)) fail(`the platform package's engine is not at ${installed}`);
  log(`installed; engine at ${installed}`);
  // Each package's own self-test, in its installed folder: the platform package's
  // (test/binary.test.js) runs the installed engine; pxsig's and the addon's (test/installed/)
  // check the CLI, the exports, the preset and the manager entry. A nested `node --test` that
  // inherits NODE_TEST_CONTEXT runs nothing, so it is dropped.
  /** @type {NodeJS.ProcessEnv} */
  const testEnv = { ...process.env };
  delete testEnv.NODE_TEST_CONTEXT;
  for (const [name, args] of /** @type {[string, string[]][]} */ ([
    [`@pxsig/cli-${id}`, []],
    ['pxsig', ['test/installed/*.test.mjs']],
    ['@pxsig/storybook-addon', ['test/installed/*.test.mjs']],
  ])) {
    const r = run(process.execPath, ['--test', ...args], {
      cwd: join(project, 'node_modules', ...name.split('/')),
      env: testEnv,
    });
    const passed = /^# pass (\d+)$/m.exec(r.stdout)?.[1];
    if (!passed || passed === '0') fail(`${name} self-test ran no tests\n${r.stdout}`);
    log(`${name} self-test: ${passed} passed`);
  }
  // React analysis's packages are not dependencies of pxsig: installing pxsig installs neither.
  for (const peer of ['babel-plugin-react-compiler', '@babel/core'])
    if (existsSync(join(project, 'node_modules', peer, 'package.json')))
      fail(`installing pxsig installed ${peer}`);
  log('React analysis: babel-plugin-react-compiler and @babel/core not installed');

  // pxsig's runs: no PXSIG_BIN, and the machine's state folders in the temp folder. Playwright
  // finds its browsers under the same folders, so its own path stays where they are.
  const state = join(tmp, 'state');
  mkdirSync(state);
  const browsers =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    (process.platform === 'win32'
      ? join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'ms-playwright')
      : process.platform === 'darwin'
        ? join(homedir(), 'Library', 'Caches', 'ms-playwright')
        : join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'ms-playwright'));
  /** @type {NodeJS.ProcessEnv} */
  const env = {
    ...process.env,
    CI: '1',
    PXSIG_FORMAT: 'plain',
    PLAYWRIGHT_BROWSERS_PATH: browsers,
  };
  for (const k of ['PXSIG_BIN', 'PXSIG_NO_DELEGATE', 'PXSIG_DEBUG', 'PXSIG_PLAYWRIGHT'])
    delete env[k];
  Object.assign(env, {
    HOME: state,
    USERPROFILE: state,
    XDG_STATE_HOME: state,
    LOCALAPPDATA: state,
  });
  // `npm exec` runs the bin shim with the `node` on PATH: this one.
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  env[pathKey] = [dirname(process.execPath), env[pathKey]]
    .filter(Boolean)
    .join(process.platform === 'win32' ? ';' : ':');

  const v = runNpm(['exec', '--offline', '--', 'pxsig', '--version', '--json'], {
    cwd: project,
    env,
  });
  /** @type {{ pxsig?: string, engine?: string | null }} */
  let versions = {};
  try {
    // `pxsig --version --json`'s answer (cli.mjs).
    versions = /** @type {typeof versions} */ (JSON.parse(v.stdout.trim().split('\n').pop() ?? ''));
  } catch {
    fail(`pxsig --version --json printed no JSON:\n${v.stdout}\n${v.stderr}`);
  }
  if (versions.pxsig !== VERSION) fail(`pxsig --version: ${versions.pxsig}, expected ${VERSION}`);
  if (!versions.engine) fail(`pxsig --version: no engine resolved without PXSIG_BIN\n${v.stdout}`);
  log(`pxsig --version: pxsig ${versions.pxsig}, engine ${versions.engine}`);

  // --- 3. doctor on a one-story project, every program it starts listed ------------------------
  const storyId = 'components-alpha--default';
  /**
   * @param {string} rel
   * @param {string | Buffer} data
   */
  const put = (rel, data) => {
    const f = join(project, rel);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, data);
  };
  put(
    'pxsig.config.json',
    JSON.stringify({
      version: 1,
      name: 'smoke',
      srcRoot: 'src',
      storybook: { url: 'http://127.0.0.1:1' },
      modes: { dark: { globals: 'theme:dark', colorScheme: 'dark' } },
    })
  );
  put(
    'src/components/Alpha/Alpha.stories.tsx',
    "export default { title: 'Components/Alpha' };\nexport const Default = {};\n"
  );
  const sig = `.pxsig/baselines/components/Alpha/${storyId}.psig`;
  put(
    '.pxsig/manifest.json',
    JSON.stringify({
      version: 2,
      project: 'smoke',
      skipped: [],
      stories: [
        {
          id: storyId,
          story: storyId,
          mode: 'dark',
          state: null,
          sig,
          importPath: 'src/components/Alpha/Alpha.stories.tsx',
          globals: 'theme:dark',
          colorScheme: 'dark',
          viewport: [900, 600],
          browser: 'chromium',
          a11y: false,
        },
      ],
    })
  );
  // The render, and its baseline packed by the installed engine.
  const png = join(project, '.pxsig', 'renders', 'latest', `${storyId}.png`);
  mkdirSync(dirname(png), { recursive: true });
  writeFileSync(png, checker(64));
  const json = join(tmp, `${storyId}.pxsig.json`);
  run(installed, ['capture', png, '--out', json, '--grid', '16']);
  mkdirSync(dirname(join(project, sig)), { recursive: true });
  run(installed, [
    'pack',
    json,
    '--out',
    join(project, sig),
    '--entry',
    JSON.stringify({ id: storyId }),
    '--image',
    png,
  ]);
  run('git', ['init', '-q'], { cwd: project });

  const d = runNpm(['exec', '--offline', '--', 'pxsig', 'doctor', '--ci'], {
    cwd: project,
    env: { ...env, PXSIG_DEBUG: 'spawn' },
    must: false,
  });
  if (d.status !== 0 && d.status !== 1)
    fail(`pxsig doctor --ci → exit ${d.status}\n${d.stdout}\n${d.stderr}`);
  const lines = d.stderr
    .split(/\r?\n/)
    .filter((l) => l.startsWith('[spawn] '))
    .map((l) => l.slice('[spawn] '.length));
  const enginePaths = [installed, realpathSync(installed)];
  /** @param {string} line */
  const program = (line) => {
    // Windows paths compare without case.
    const fold = (/** @type {string} */ t) => (process.platform === 'win32' ? t.toLowerCase() : t);
    const e = enginePaths.find(
      (p) => fold(line) === fold(p) || fold(line).startsWith(fold(`${p} `))
    );
    if (e) return 'engine';
    const first = line.split(' ')[0];
    if (first === 'git') return 'git';
    if (/^node(\.exe)?$/i.test(first.split(/[\\/]/).pop() ?? '')) return 'node';
    return null;
  };
  log(`doctor --ci → exit ${d.status}; programs started:`);
  for (const l of lines) console.log(`  ${program(l) ?? 'NOT ALLOWED'}: ${l}`);
  const others = lines.filter((l) => !program(l));
  if (others.length)
    fail(`pxsig started a program outside node, git and the engine:\n  ${others.join('\n  ')}`);
  if (!lines.some((l) => program(l) === 'engine'))
    fail(`doctor started no engine from ${installed.split(sep).slice(-5).join('/')}\n${d.stderr}`);
  log('ok');
} finally {
  if (keep) log(`kept ${tmp}`);
  else rmSync(tmp, { recursive: true, force: true });
}

/**
 * A size×size checkerboard PNG.
 * @param {number} size
 */
function checker(size) {
  return pngOf(size, size, (x, y) => {
    const v = ((x >> 3) + (y >> 3)) % 2 ? 230 : 40;
    return [v, v, v];
  });
}
