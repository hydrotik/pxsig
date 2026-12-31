/**
 * check/setup.mjs — `pxsig check` before it selects anything: the flags, the project and its run
 * manifest, the refusals that need no Storybook (`--kind`, `--update` without a person, a
 * conflicted store, a missing engine), the gates this run enforces, and `rust()`, the engine call
 * every stage uses, and the steps it shows (check/steps.mjs). Prints the run's first line.
 */
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { constants as osConstants } from 'node:os';
import { conflictedStoreFiles } from '../lib/approvals.mjs';
import { parseArgs, strFlag } from '../lib/args.mjs';
import { humanAtTerminal, whyNotPerson } from '../lib/term.mjs';
import {
  flagLayer,
  openProject,
  runDirFor,
  suiteManifestEntries,
  writeRunManifest,
} from '../lib/workspace.mjs';
import { relPath } from '../lib/paths.mjs';
import { herePath } from '../lib/machine.mjs';
import { leadLine, resolveOrExit } from '../lib/enforcement.mjs';
import { engineFault, runEngine } from '../lib/engine-run.mjs';
import { checkSteps } from './steps.mjs';
/** @import { Project } from '../types.js' */

/** @typedef {(m: string, code?: number) => never} Die */
/** @typedef {ReturnType<typeof openCheck>} CheckSetup */

/** @param {string[]} argv the arguments after `check` */
export function openCheck(argv) {
  const { flags } = parseArgs(argv);
  const str = (/** @type {string} */ k) => strFlag(flags, k);
  // The steps on stderr (check/steps.mjs); a step still running at an exit ends failed.
  const steps = checkSteps();
  process.once('exit', () => steps.end());
  /** @type {(m: string, code?: number) => never} */
  const die = (m, code = 2) => (steps.end(), console.error(`[check] ${m}`), process.exit(code));
  /** @type {Project} */
  let P;
  try {
    P = openProject({
      workspace: str('workspace'),
      project: str('project'),
      flags: flagLayer(flags),
    });
  } catch (e) {
    // openProject throws an Error (a SetupError) that says what is wrong.
    die(/** @type {Error} */ (e).message);
  }
  const rustBin = P.rustBin;
  const reports = P.store.reports;
  const concurrency = Number(flags.concurrency) || 8;
  const retries = flags.retries === undefined ? 2 : Number(flags.retries);
  const suite = str('suite');
  const manifestPath = P.manifestPath(suite);
  let run;
  // Beside another holder of the store lock (the server, a check), not in its .run/, which the
  // holder's engine reads: a temporary folder until this check takes the lock (check/prepare.mjs
  // then writes .run/ and removes it) or hands over or refuses. Removed on exit and on a signal.
  const runDir = runDirFor(P);
  /** The listeners that remove it, which prepare.mjs takes off once it has. */
  /** @type {[string, () => void][]} */
  const runDirListeners = [];
  if (runDir) {
    const gone = () => rmSync(runDir, { recursive: true, force: true });
    runDirListeners.push(['exit', gone]);
    const sigs =
      process.platform === 'win32' ? ['SIGINT', 'SIGTERM'] : ['SIGINT', 'SIGTERM', 'SIGHUP'];
    for (const sig of /** @type {NodeJS.Signals[]} */ (sigs)) {
      const on = () => {
        gone();
        // The signal's own end when nothing else listens (not on Windows); else the exit code for it.
        if (process.listenerCount(sig) === 0 && process.platform !== 'win32')
          process.kill(process.pid, sig);
        else process.exit(128 + (osConstants.signals[sig] ?? 0));
      };
      runDirListeners.push([sig, on]);
    }
    for (const [ev, fn] of runDirListeners) process.once(ev, fn);
  }
  try {
    run = writeRunManifest(P, manifestPath, { dir: runDir });
  } catch (e) {
    // writeRunManifest throws an Error that says what is wrong.
    die(/** @type {Error} */ (e).message);
  }
  const runPath = run.path;
  const manifest = run.manifest;
  const pngDir = P.store.latest;
  const diffDir = P.store.diffLatest;
  const rel = (/** @type {string} */ p) => relPath(P.workspaceRoot, p);
  // A suite run keeps its own report, so the main report stays intact.
  const outName = str('out') ?? (suite ? `check-${suite}` : 'check');
  /**
   * The suite manifests' entries, whose decisions a check of the main manifest keeps
   * (check/report.mjs). Read before anything renders: one with an unsafe id or `sig` stops the
   * check here, before a render or a report is written.
   * @type {{ id: string, sig: string }[]}
   */
  let suiteEntries = [];
  if (outName === 'check' && !suite)
    try {
      suiteEntries = suiteManifestEntries(P);
    } catch (e) {
      // checkManifest throws a SetupError that names the manifest and the entry.
      die(/** @type {Error} */ (e).message);
    }
  // --kind (with --update) is written on every log line, --reason kept beside each line's ref in
  // the git-ignored reports/ (lib/decisions.mjs): `--kind environment` re-takes baselines for a
  // new render environment and leaves the accepted a11y list as it is.
  const kind = str('kind');
  if (kind != null && !/^[a-z][a-z0-9-]{0,15}$/.test(kind))
    die(
      `--kind takes a short lower-case word (up to 16 characters, e.g. environment); got "${kind}"`
    );
  // pxsig's own kind for a record repair, which is not a review (lib/integrity/unreviewed.mjs).
  if (kind === 'record-repair')
    die(
      "--kind record-repair is pxsig's own (record repairs, which are not a review): use another word"
    );
  if ((kind != null || str('reason') != null || flags['allow-masks'] != null) && !flags.update)
    die('--kind, --reason and --allow-masks go with --update');
  if (flags.update && !humanAtTerminal())
    die(
      `--update writes baselines without review: run it yourself in a terminal (${whyNotPerson()})`,
      3
    );
  // A merge or rebase that left store files conflicted: checking against one side of
  // a half-merged baseline would mislead, so stop and say how to finish (docs/ci.md, "Rebasing with baselines").
  const conflicted = conflictedStoreFiles(P);
  if (conflicted.length)
    die(
      `${conflicted.length} store files are conflicted (a merge or rebase is not finished): ${conflicted.slice(0, 5).join(', ')}${conflicted.length > 5 ? ', …' : ''}. Take main's version of each baseline (\`git checkout --ours <file>\` during a rebase, \`--theirs\` during a merge), keep both sides' lines of a log, then \`pxsig check --since main\` and approve what changed again (docs/ci.md, "Rebasing with baselines").`
    );
  // Warn mode: which gates this run enforces (only committed config, or a person's --warn, lowers one).
  // Resolved under --update too, so what resolveEnforcement refuses (a PXSIG_ENFORCEMENT other than
  // `enforce`, an unknown gate in --warn or --enforce, --warn without a person at a terminal) stops
  // it as it stops a check; an invalid enforcement block already stopped the project's load. There
  // only the runtime gate applies (check/update.mjs).
  const resolved = resolveOrExit(P, { flags }, (m) => console.error(`[check] ${m}`));
  const enf = flags.update ? null : resolved;
  const lead = enf && leadLine(enf);
  if (lead) console.log(`[pxsig] ${lead}`);
  if (!existsSync(rustBin))
    die(
      `the pxsig binary is missing (${herePath(rustBin)}): install the platform package, or build it with \`cargo build --release\``
    );
  mkdirSync(reports, { recursive: true });

  /**
   * One engine command (lib/engine-run.mjs: it always ends). `partial`: exit 2 with a JSON answer
   * is some entries failing (`baseline`), not the command. Killed, timed out, ended by a signal or
   * not started: the check stops (exit 2) with the reason.
   * @param {string[]} args
   * @param {{ allowFail?: boolean, partial?: boolean }} [opts]
   */
  const rust = async (args, { allowFail = true, partial = false } = {}) => {
    const t = performance.now();
    const r = await runEngine(rustBin, args, { cwd: P.workspaceRoot });
    const fault = engineFault(args, r);
    if (fault) die(fault);
    const answered = partial && r.stdout.trimStart().startsWith('{');
    if ((r.status === 2 && !answered) || (!allowFail && r.status !== 0))
      die(`pxsig ${args[0]} failed: ${r.stderr || r.stdout}`);
    return { out: r.stdout, ms: performance.now() - t, status: r.status };
  };
  console.log(
    `[check] project ${P.name}${suite ? ` · suite ${suite}` : ''} · ${manifest.stories.length} entries · store ${rel(P.store.root)}`
  );
  return {
    flags,
    str,
    die,
    steps,
    P,
    reports,
    concurrency,
    retries,
    suite,
    manifestPath,
    runPath,
    /** The temporary folder the run manifest is in while another process holds the lock. */
    runDir,
    runDirListeners,
    manifest,
    suiteEntries,
    pngDir,
    diffDir,
    rel,
    outName,
    kind,
    enf,
    /** The runtime gate this run resolved (under --update too: check/update.mjs). */
    runtimeGate: resolved.gates.runtime,
    rust,
  };
}
