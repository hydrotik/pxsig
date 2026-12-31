#!/usr/bin/env node
/**
 * gate-noise.mjs — the gate's false positives on renders of the same content: run to run on one
 * machine, and machine to machine on one OS. The noise workflow (.github/workflows/gate-noise.yml)
 * renders on each runner and compares in one job; run it before a release that changes the gate's
 * defaults (docs/releasing.md).
 *
 *   node tools/gate-noise.mjs render --label <name> --out <dir> [--runs 2] [--suites example,dashboard] [--build <dashboard>]
 *   node tools/gate-noise.mjs compare --from <dir> [--json <file>] [--summary <file>]
 *
 * render: each suite rendered `--runs` times on this machine, into <out>/<suite>/run<n>/<id>.png,
 * with <out>/meta.json (the label, OS, architecture, Chromium and GPU class; no host or user name)
 * and <out>/<suite>/settings.json (grid, cell policy, gate); for the example, each run's check rows'
 * `runtime` in <out>/example/run<n>.runtime.json (lib/noise-runtime.mjs); for the dashboard, each
 * screen's page exceptions, of the runtime gate's signals the only one its check records, in
 * <out>/dashboard/run<n>.page-errors.json (lib/noise-page-errors.mjs). Suites:
 *   example    examples/single-package, staged and built as scripts/examples-test.mjs does, rendered
 *              by `pxsig check --full` on an empty store (every entry NEW: renders, no baseline);
 *   dashboard  the dashboard's fixture screens, `pxsig dashboard check`, both themes: the build
 *              `--build` names, else this repository's own (`pnpm build:dashboard`: the hydrotik
 *              design system at the pinned commit, scripts/dashboard-build.mjs).
 * compare: every machine folder under --from (each has a meta.json), scored by the engine
 * (lib/noise-compare.mjs), the runtime gate on the same stories where the runs kept their
 * `runtime` (lib/noise-runtime.mjs), and the page exceptions that come and go on the same
 * dashboard screens (lib/noise-page-errors.mjs). Writes the numbers as JSON and the tables as
 * Markdown (append; GitHub's job summary when --summary is $GITHUB_STEP_SUMMARY). Never writes a
 * baseline into a store.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { USAGE, noiseArgs } from './lib/gate-noise-flags.mjs';
import { compareAll, markdown, pngs } from './lib/noise-compare.mjs';
import { clearRun, runtimeFile, runtimeRecord } from './lib/noise-runtime.mjs';
import { pageErrorFile, pageErrorRecord } from './lib/noise-page-errors.mjs';
import { DEFAULTS } from '../packages/pxsig/src/lib/workspace/layers.mjs';
import { rustBinary } from '../packages/pxsig/src/lib/workspace/peers.mjs';
/** @import { Machine, Settings } from './lib/noise-compare.mjs' */

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bin = rustBinary();
const log = (/** @type {string} */ m) => console.log(`[gate-noise] ${m}`);

const { cmd, flags } = noiseArgs(process.argv.slice(2));

/** Copy the renders in `from` into `to`; returns how many. */
function copyPngs(/** @type {string} */ from, /** @type {string} */ to) {
  mkdirSync(to, { recursive: true });
  const names = pngs(from);
  for (const f of names) copyFileSync(join(from, f), join(to, f));
  return names.length;
}

/**
 * @typedef {{ stage: (name: string) => string, install: (dir: string) => void,
 *   pnpm: (args: string[], cwd: string, opts?: object) => unknown,
 *   serveStatic: (root: string) => Promise<{ port: number, close: () => boolean }>,
 *   pxsig: (args: string[], cwd: string) => { status: number | null, stdout: string, stderr: string },
 *   env: NodeJS.ProcessEnv }} Examples
 */

/**
 * examples/single-package, rendered `runs` times by `pxsig check --full` on an empty store.
 * @param {string} out
 * @param {number} runs
 * @returns {Promise<{ chromium: string | null, gpu: string | null }>}
 */
async function renderExample(out, runs) {
  // The examples' own harness (scripts/examples/shared.mjs): staging, install, a static server.
  const ex = /** @type {Examples} */ (await import('../scripts/examples/shared.mjs'));
  const dir = ex.stage('single-package');
  ex.install(dir);
  ex.pnpm(['build-storybook'], dir, { stdio: 'inherit' });
  const server = await ex.serveStatic(join(dir, 'storybook-static'));
  ex.env.PXSIG_STORYBOOK_URL = `http://127.0.0.1:${server.port}`;
  const store = join(dir, '.pxsig');
  const project = ['--project', 'example-single'];
  try {
    const m = ex.pxsig(['manifest', ...project], dir);
    if (m.status !== 0) throw new Error(`manifest → ${m.status}\n${m.stdout}\n${m.stderr}`);
    for (let i = 1; i <= runs; i++) {
      // The renders and the reports read below go, so each run's are its own (a check that stops
      // early fails those reads rather than keeping the run before's).
      clearRun(store);
      // Every entry is NEW (no baseline): exit 1, with every render on disk.
      const r = ex.pxsig(['check', '--full', ...project, '--no-a11y'], dir);
      if (r.status !== 0 && r.status !== 1)
        throw new Error(`check → ${r.status}\n${r.stdout}\n${r.stderr}`);
      const n = copyPngs(join(store, 'renders', 'latest'), join(out, `run${i}`));
      // What this run's pages said (the rows' `runtime`), for the runtime gate's false positives.
      const written = /** @type {Parameters<typeof runtimeRecord>[0]} */ (
        JSON.parse(readFileSync(join(store, 'reports', 'check.json'), 'utf8'))
      );
      const rt = runtimeRecord(written);
      writeFileSync(runtimeFile(join(out, `run${i}`)), JSON.stringify(rt, null, 2));
      const errs = rt.rows.filter((r) => r.runtime?.errors.length).length;
      log(`example: run ${i}, ${n} renders, ${errs} with a runtime error`);
    }
    // What the check wrote (pxsig's own files): its settings and the render environment.
    const run = /** @type {Settings} */ (
      JSON.parse(readFileSync(join(store, 'reports', '.run', 'manifest.json'), 'utf8'))
    );
    const check =
      /** @type {{ envs?: Record<string, { browser?: { version?: string }, render?: { gpu?: string } }> }} */ (
        JSON.parse(readFileSync(join(store, 'reports', 'check.json'), 'utf8'))
      );
    /** @type {Settings} */
    const settings = {
      grid: run.grid,
      minCellPx: run.minCellPx ?? null,
      detail: run.detail !== false,
      gate: run.gate,
    };
    writeFileSync(join(out, 'settings.json'), JSON.stringify(settings, null, 2));
    const env = Object.values(check.envs ?? {})[0];
    return { chromium: env?.browser?.version ?? null, gpu: env?.render?.gpu ?? null };
  } finally {
    server.close();
  }
}

/**
 * The dashboard's fixture screens, rendered `runs` times: of the build in `prebuilt`, else of
 * this repository's build (the hydrotik design system at the pinned commit).
 * @param {string} out
 * @param {number} runs
 * @param {string} [prebuilt]
 */
function renderDashboard(out, runs, prebuilt) {
  const tmp = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'pxsig-noise-dash-'));
  const build = prebuilt ? resolve(prebuilt) : join(tmp, 'build');
  if (!prebuilt) {
    // pnpm is a .cmd shim on Windows, which Node starts only through a shell (a CI runner's harness).
    const win = process.platform === 'win32';
    const b = spawnSync(win ? 'pnpm.cmd' : 'pnpm', ['--filter', '@pxsig/dashboard', 'build'], {
      cwd: repo,
      stdio: 'inherit',
      shell: win,
      env: { ...process.env, PXSIG_DASHBOARD_OUT: build },
    });
    if (b.status !== 0) throw new Error(`dashboard build → ${b.status}`);
  }
  const cli = join(repo, 'packages', 'pxsig', 'bin', 'pxsig.mjs');
  for (let i = 1; i <= runs; i++) {
    const shots = join(tmp, `run${i}`);
    const args = ['dashboard', 'check', '--build', build, '--reference', build, '--out', shots];
    const r = spawnSync(process.execPath, [cli, ...args], {
      cwd: tmp,
      stdio: 'inherit',
      env: { ...process.env, PXSIG_BIN: bin },
    });
    // 1: a screen with a finding, its shot still taken. 2: a setup problem.
    if (r.status !== 0 && r.status !== 1) throw new Error(`dashboard check → ${r.status}`);
    const n = copyPngs(join(shots, 'shots', 'adapter'), join(out, `run${i}`));
    // Each screen's page exceptions: of the runtime gate's signals, the only one the dashboard
    // check records.
    const report = /** @type {Parameters<typeof pageErrorRecord>[0]} */ (
      JSON.parse(readFileSync(join(shots, 'report.json'), 'utf8'))
    );
    const pe = pageErrorRecord(report);
    writeFileSync(pageErrorFile(join(out, `run${i}`)), JSON.stringify(pe, null, 2));
    const errs = pe.screens.filter((s) => s.errors.length).length;
    log(`dashboard: run ${i}, ${n} screens, ${errs} with a page exception`);
  }
  /** @type {Settings} */
  const settings = { grid: 64, minCellPx: 8, detail: true, gate: DEFAULTS.gate };
  writeFileSync(join(out, 'settings.json'), JSON.stringify(settings, null, 2));
  rmSync(tmp, { recursive: true, force: true });
}

async function render() {
  const label = flags.label ?? '';
  if (!/^[a-z0-9-]{1,40}$/.test(label) || !flags.out) {
    console.error(USAGE);
    process.exit(2);
  }
  const out = resolve(flags.out);
  const runs = Number(flags.runs ?? 2);
  const suites = (flags.suites ?? 'example,dashboard').split(',');
  mkdirSync(out, { recursive: true });
  /** @type {Omit<Machine, 'dir'>} */
  const meta = {
    label,
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    chromium: null,
    gpu: null,
  };
  if (suites.includes('example'))
    Object.assign(meta, await renderExample(join(out, 'example'), runs));
  if (suites.includes('dashboard')) renderDashboard(join(out, 'dashboard'), runs, flags.build);
  writeFileSync(join(out, 'meta.json'), JSON.stringify(meta, null, 2));
  log(
    `${suites.join(', ')} rendered ${runs}× as ${label} (${meta.platform}-${meta.arch}, GPU ${meta.gpu ?? 'unknown'})`
  );
}

function compare() {
  const report = compareAll(bin, resolve(flags.from ?? 'gate-noise'));
  const md = markdown(report);
  if (flags.json) writeFileSync(flags.json, `${JSON.stringify(report, null, 2)}\n`);
  if (flags.summary) writeFileSync(flags.summary, md, { flag: 'a' });
  console.log(md);
}

if (cmd === 'render') await render();
else compare();
