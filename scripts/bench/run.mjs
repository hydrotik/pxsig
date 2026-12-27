#!/usr/bin/env node
/**
 * run.mjs — the scale benchmark (docs/benchmark.md): pxsig's read paths on a store of
 * hydrotik's size, against fixed budgets and the last release's times.
 *
 *   node scripts/bench/run.mjs [--runs 5] [--out results.json] [--keep] [--dir <existing store>]
 *                              [--against <an installed pxsig package folder>] [--checkout]
 *
 * Times this commit as users install it: packed the way a release packs it and installed in a
 * temporary folder with this checkout's engine as its platform package (pack.mjs). --checkout times
 * packages/pxsig in place instead, for profiling: a git checkout also pays for checkout-only work
 * (doctor's git calls for the dashboard source, pxsigSource in build-identity.mjs), so its times are
 * not what a user sees. Generates a synthetic project (generate-store.mjs) in a temporary folder,
 * then times, as a person would run them (a fresh `node` process each, start-up included):
 *   affected  `pxsig affected --since HEAD~1`
 *   list      `pxsig list`
 *   doctor    `pxsig doctor --offline`
 *   plan      `pxsig approve plan --all-changed --reason …`
 *   data      the dashboard's data: `buildData()` and its JSON, what GET /__pxsig/data answers
 *   ledger    the integrity ledger twice in one process, as `pxsig serve` computes it on start and
 *             again after each decision and check (the second pass reuses what the first read)
 *   compare   the engine's `check` over every entry of each run manifest (the main manifest and
 *             the matrix suite), without the content cache, environment plan or history line
 *   report    `pxsig report`: the static report, its data and every image (skipped with --checkout
 *             when packages/pxsig has no built dashboard)
 * One warm-up run, then the median of --runs. With --against, the same steps also run on that
 * pxsig (the last release, installed from npm), on the same store and runner, alternating with
 * this commit run by run so that a slower stretch of the runner hits both. Prints a table,
 * appends it to $GITHUB_STEP_SUMMARY when set, writes the results (in baseline.json's shape) to
 * --out.
 *
 * Fails (exit 1) when a median is over its budget (BUDGETS below; docs/benchmark.md#what-it-times),
 * or, with --against, more than 30% (RELEASE_RATIO) and more than RELEASE_FLOOR_MS slower than the
 * release's median. More than 50% (and SLACK_MS) over the time baseline.json records for this OS
 * is a warning only: that baseline is one nightly sample from another night, and shared runners
 * differ by more than that from night to night. baseline.json is refreshed at each release from
 * the nightly run's `bench-results` artifact (docs/releasing.md).
 */
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { platform, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { generateStore } from './generate-store.mjs';
import { flags } from '../lib/flags.mjs';
import { installedEnv, packedInstall } from './pack.mjs';

/** @import { BenchBaseline, Step, StepTimes, Verdict } from './types.js' */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const cli = join(root, 'packages', 'pxsig', 'bin', 'pxsig.mjs');
const report = join(root, 'packages', 'pxsig', 'src', 'report.mjs');
const workspace = join(root, 'packages', 'pxsig', 'src', 'lib', 'workspace.mjs');

/**
 * Milliseconds. `plan` has the same budget as the other whole-store commands.
 * @type {Record<Step, number | null>}
 */
export const BUDGETS = {
  affected: 2000,
  list: 3000,
  doctor: 3000,
  plan: 3000,
  data: 2000,
  ledger: null,
  compare: null,
  report: null,
};
/**
 * Against baseline.json (another night, a warning only): under this, a rise is the runner, not a
 * regression.
 */
export const SLACK_MS = 100;
/**
 * Slower than the last release by more than this factor (and RELEASE_FLOOR_MS) fails. Both run in
 * the same job, alternating, so runner drift between nights cancels out; what is left is run-to-run
 * spread on one runner (docs/benchmark.md#against-the-last-release).
 */
export const RELEASE_RATIO = 1.3;
/**
 * The least rise over the release that fails, for a step so fast that 30% of it is a few
 * milliseconds of process start-up. It only decides under 25 / 0.3 ≈ 83 ms; above that the ratio
 * does, so a 100 ms step is held to 30% like the others.
 */
export const RELEASE_FLOOR_MS = 25;

/** In a step's arguments: the empty folder the step writes into, made for each run. */
const OUT = '{out}';
/** @type {Record<Step, string[] | null>} */
const STEPS = {
  affected: ['affected', '--since', 'HEAD~1', '--json'],
  list: ['list', '--json'],
  doctor: ['doctor', '--offline', '--json'],
  plan: [
    'approve',
    'plan',
    '--all-changed',
    '--reason',
    'The benchmark plans every changed entry at once.',
    '--json',
  ],
  data: null,
  ledger: null,
  compare: null,
  report: ['report', '--out', OUT],
};
// Exit codes that are a result, not a failure: doctor 1 = findings (the synthetic edit makes some).
/** @type {Record<Step, (number | null)[]>} */
const OK = {
  affected: [0],
  list: [0],
  doctor: [0, 1],
  plan: [0, 1],
  data: [0],
  ledger: [0],
  compare: [0],
  report: [0],
};

/**
 * The data step's script for one pxsig package folder.
 * @param {{ report: string, workspace: string }} pkg
 */
const dataScript = (pkg) => `
const { openProject } = await import(${JSON.stringify(pathToFileURL(pkg.workspace).href)});
const { buildData } = await import(${JSON.stringify(pathToFileURL(pkg.report).href)});
const body = JSON.stringify(buildData(openProject({ cwd: process.cwd() })));
process.stdout.write(String(body.length));
`;

/**
 * The ledger step's script: the ledger as the server computes it (lib/integrity.mjs `reconcile`,
 * offline), on start and once more.
 * @param {{ workspace: string }} pkg
 */
const ledgerScript = (pkg) => `
const { openProject } = await import(${JSON.stringify(pathToFileURL(pkg.workspace).href)});
const { loadStoryIndex, reconcile, resolveContext } = await import(${JSON.stringify(pathToFileURL(join(dirname(pkg.workspace), 'integrity.mjs')).href)});
const ctx = resolveContext(openProject({ cwd: process.cwd() }));
const index = await loadStoryIndex(ctx, { offline: true });
for (let i = 0; i < 2; i++) await reconcile(ctx, { index });
`;

/**
 * The compare step's script: each manifest's run manifest (writeRunManifest), then the engine's
 * `check` over every entry of it, without the content cache (so every entry is compared), the
 * environment plan or the history line that check/compare.mjs passes. Diffs go to the step's own folder (PXSIG_BENCH_OUT).
 * @param {{ workspace: string }} pkg
 */
const compareScript = (pkg) => `
const { spawnSync } = await import('node:child_process');
const { join } = await import('node:path');
const { openProject, writeRunManifest } = await import(${JSON.stringify(pathToFileURL(pkg.workspace).href)});
const P = openProject({ cwd: process.cwd() });
const out = process.env.PXSIG_BENCH_OUT;
for (const suite of [null, 'matrix']) {
  const run = writeRunManifest(P, P.manifestPath(suite), { dir: out });
  const r = spawnSync(P.rustBin, ['check', '--manifest', run.path, '--png-dir', P.store.latest, '--root', P.workspaceRoot, '--out-dir', join(out, 'diffs'), '--json'], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  // 1: some entries failed their gate (the synthetic edit changes some).
  if (r.status !== 0 && r.status !== 1) throw new Error(\`check: exit \${r.status} \${r.stderr || r.error?.message}\`);
  if (!JSON.parse(r.stdout).results.length) throw new Error(\`check compared no entries of \${run.path}\`);
}
`;

/** The script of each step that is not a command. */
const SCRIPTS = { data: dataScript, ledger: ledgerScript, compare: compareScript };

/**
 * The files a step runs, in a pxsig package folder (this checkout's packages/pxsig, or an
 * installed one).
 * @param {string} dir
 */
export const packageFiles = (dir) => ({
  cli: join(dir, 'bin', 'pxsig.mjs'),
  report: join(dir, 'src', 'report.mjs'),
  workspace: join(dir, 'src', 'lib', 'workspace.mjs'),
});

/**
 * One run of a step in the store `dir`, in milliseconds; throws when it exits with a code not in
 * OK.
 * @param {Step} step
 * @param {string} dir
 * @param {NodeJS.ProcessEnv} env
 * @param {{ cli: string, report: string, workspace: string }} [pkg]
 */
export function once(step, dir, env, pkg = { cli, report, workspace }) {
  const out = mkdtempSync(join(tmpdir(), `pxsig-bench-${step}-`));
  const args = STEPS[step]
    ? [pkg.cli, ...STEPS[step].map((a) => (a === OUT ? out : a))]
    : ['--input-type=module', '-e', SCRIPTS[/** @type {keyof typeof SCRIPTS} */ (step)](pkg)];
  const t0 = process.hrtime.bigint();
  const r = spawnSync(process.execPath, args, {
    cwd: dir,
    env: { ...env, PXSIG_BENCH_OUT: out },
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  // Outside the time: what the step wrote (the report holds a copy of every image).
  rmSync(out, { recursive: true, force: true, maxRetries: 5 });
  if (!OK[step].includes(r.status))
    throw new Error(
      `${step}: exit ${r.status}\n${(r.stderr || r.stdout || r.error?.message || '').slice(0, 2000)}`
    );
  return ms;
}

const median = (/** @type {number[]} */ xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/**
 * Each step's verdict against its budget, the baseline for this OS and, when given, the last
 * release's times from the same run.
 * @param {StepTimes} times
 * @param {StepTimes | null | undefined} base
 * @param {StepTimes | null} [release]
 * @returns {Verdict[]}
 */
export function judge(times, base, release = null) {
  // `Object.entries` widens the keys: they are StepTimes' own, steps.
  return /** @type {[Step, number][]} */ (Object.entries(times)).map(([step, ms]) => {
    const budget = BUDGETS[step];
    const was = base?.[step] ?? null;
    const limit = was == null ? null : Math.max(was * 1.5, was + SLACK_MS);
    const rel = release?.[step] ?? null;
    const relLimit = rel == null ? null : Math.max(rel * RELEASE_RATIO, rel + RELEASE_FLOOR_MS);
    const why = [];
    const warn = [];
    if (budget != null && ms > budget) why.push(`over the ${budget} ms budget`);
    if (relLimit != null && ms > relLimit)
      why.push(
        `more than ${Math.round((RELEASE_RATIO - 1) * 100)}% slower than the last release in this run (${rel} ms)`
      );
    if (limit != null && ms > limit)
      // A limit only exists with a baseline time.
      warn.push(
        `more than 50% over the last release (${Math.round(/** @type {number} */ (was))} ms)`
      );
    return { step, ms, budget, was, limit, rel, relLimit, fail: why.length > 0, why, warn };
  });
}

/** A verdict as the table's Result column shows it. */
const result = (/** @type {Verdict} */ v) =>
  v.fail
    ? `**fail**: ${[...v.why, ...v.warn].join('; ')}`
    : v.warn.length
      ? `warn: ${v.warn.join('; ')}`
      : 'ok';

const USAGE = `usage: node scripts/bench/run.mjs [--runs 5] [--out results.json] [--keep] [--dir <existing store>]
                             [--against <an installed pxsig package folder>] [--checkout]`;

async function main() {
  const { values: args } = flags(
    process.argv.slice(2),
    {
      runs: { type: 'string', default: '5' },
      out: { type: 'string' },
      keep: { type: 'boolean', default: false },
      dir: { type: 'string' },
      against: { type: 'string' },
      checkout: { type: 'boolean', default: false },
    },
    USAGE
  );
  const runs = Number(args.runs);
  const againstDir = args.against;
  const against = againstDir ? packageFiles(resolve(againstDir)) : null;
  // The release's own engine (its platform package), not this checkout's build.
  const releaseEnv = installedEnv(process.env);
  const checkout = args.checkout;
  const releaseVersion = againstDir
    ? /** @type {{ version: string }} */ (
        JSON.parse(readFileSync(join(resolve(againstDir), 'package.json'), 'utf8'))
      ).version
    : null;
  const given = args.dir;
  const dir = given ? resolve(given) : mkdtempSync(join(tmpdir(), 'pxsig-bench-'));
  const packDir = checkout ? null : mkdtempSync(join(tmpdir(), 'pxsig-bench-pack-'));
  // pxsig's package.json.
  const version = /** @type {{ version: string }} */ (
    JSON.parse(readFileSync(join(root, 'packages', 'pxsig', 'package.json'), 'utf8'))
  ).version;
  try {
    /** @type {{ cli: string, report: string, workspace: string }} */
    let self = { cli, report, workspace };
    let env = { ...process.env };
    if (packDir) {
      const t0 = Date.now();
      self = packageFiles(packedInstall(packDir));
      env = installedEnv(process.env);
      console.log(`[bench] packed and installed this commit (${Date.now() - t0} ms)`);
    }
    const what = checkout ? 'this checkout' : 'this commit, packed and installed';
    let store = null;
    if (!given) {
      const t0 = Date.now();
      store = generateStore(dir);
      console.log(
        `[bench] store: ${store.entries} entries + ${store.matrix} matrix, ${store.renders} renders, ${store.storyFiles} story files (${Date.now() - t0} ms)`
      );
    }
    /** @type {StepTimes} */
    const times = {};
    /** @type {StepTimes} */
    const release = {};
    /** @type {string[]} */
    const notCompared = [];
    // `pxsig report` copies the built dashboard: a checkout without one cannot run it.
    const noDashboard =
      checkout && !existsSync(join(root, 'packages', 'pxsig', 'dist', 'dashboard'));
    if (noDashboard)
      console.log('[bench] report: packages/pxsig has no built dashboard, not timed');
    // STEPS' own keys: the steps.
    for (const step of /** @type {Step[]} */ (Object.keys(STEPS))) {
      if (step === 'report' && noDashboard) continue;
      // A step the release cannot run (a store it does not read) is reported, not compared.
      const rel = () => {
        if (!against || notCompared.includes(step)) return null;
        try {
          return once(step, dir, releaseEnv, against);
        } catch (e) {
          notCompared.push(step);
          console.log(
            `[bench] ${step}: pxsig ${releaseVersion} could not run it, not compared (${String(/** @type {Error} */ (e).message).split('\n')[0]})`
          );
          return null;
        }
      };
      once(step, dir, env, self);
      rel();
      /** @type {number[]} */
      const xs = [];
      /** @type {number[]} */
      const ys = [];
      for (let i = 0; i < runs; i++) {
        xs.push(once(step, dir, env, self));
        const y = rel();
        if (y != null) ys.push(y);
      }
      times[step] = Math.round(median(xs));
      if (ys.length === runs) release[step] = Math.round(median(ys));
    }
    const os = platform();
    const baselinePath = join(here, 'baseline.json');
    // baseline.json, as a release commits it (an earlier --out).
    const baseline = existsSync(baselinePath)
      ? /** @type {BenchBaseline} */ (JSON.parse(readFileSync(baselinePath, 'utf8')))
      : null;
    const base = baseline?.times?.[os] ?? null;
    const verdicts = judge(times, base, against ? release : null);
    const rows = verdicts.map(
      (v) =>
        `| ${v.step} | ${v.ms} | ${v.budget ?? '—'} | ${v.rel ?? '—'} | ${v.was ?? '—'} | ${result(v)} |`
    );
    const table = [
      `### pxsig scale benchmark (${os}, node ${process.version}, pxsig ${version})`,
      '',
      // `base` comes from `baseline`: set only when it is.
      `Median of ${runs} runs of ${what}, in ms. Same run: ${against ? `pxsig ${releaseVersion}, alternating with ${what}` : 'none (no --against)'}. Baseline: ${base ? `pxsig ${/** @type {BenchBaseline} */ (baseline).pxsig}` : `none for ${os} yet (budgets only)`}.`,
      '',
      '| Step | Median | Budget | Release, same run | Baseline | Result |',
      '| --- | --- | --- | --- | --- | --- |',
      ...rows,
      '',
    ].join('\n');
    console.log(table);
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, table + '\n');
    const out = args.out;
    // The whole baseline with this OS's times replaced: a release commits the file as it is.
    if (out)
      writeFileSync(
        out,
        JSON.stringify(
          {
            ...baseline,
            pxsig: version,
            measuredAt: new Date().toISOString(),
            node: process.version,
            runs,
            times: { ...baseline?.times, [os]: times },
            ...(against ? { release: { pxsig: releaseVersion, os, times: release } } : {}),
          },
          null,
          2
        ) + '\n'
      );
    // On GitHub, a warning is also an annotation on the run, so it is seen without failing it.
    if (process.env.GITHUB_ACTIONS)
      for (const v of verdicts) for (const w of v.warn) console.log(`::warning::${v.step}: ${w}`);
    if (verdicts.some((v) => v.fail)) process.exitCode = 1;
  } finally {
    if (packDir && !args.keep) rmSync(packDir, { recursive: true, force: true, maxRetries: 5 });
    else if (packDir) console.log(`[bench] kept ${packDir}`);
    if (!given && !args.keep) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    else if (!given) console.log(`[bench] kept ${dir}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
