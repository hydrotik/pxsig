/**
 * screens-retake.mjs — `screens-check.mjs --update --kind environment`: re-take pxsig's own
 * baselines that pass but were made in another render environment (a new image, new launch
 * arguments), in the store of the project checked (`--project pxsig` or `plain`).
 *
 * Only entries that pass the gate and whose baseline's environment differs from this render's
 * (`envMatch` `mismatch` or `unknown`) are written, from this run's render, with that render's
 * environment, and logged in approvals.ndjson as `pxsig check --update --kind environment` logs
 * them (packages/pxsig/src/check/write-baselines.mjs), `via: "screens-update"`. Refused: an entry
 * that fails the gate, did not render or is new, a masks change, and the whole run when anything in
 * it failed (a changed screen, a lock, a finding, an unstable render): a re-take is for a run that
 * differs only in its environment. A person at a terminal only (exit 3 otherwise), after typing
 * `UPDATE <n> BASELINES`; it never runs in CI.
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { writeBaselines } from '../../packages/pxsig/src/check/write-baselines.mjs';
import { takeLock } from '../../packages/pxsig/src/lib/lock.mjs';
import { ask, humanAtTerminal, whyNotPerson } from '../../packages/pxsig/src/lib/term.mjs';
import { verdictEngine } from './screens-verdict.mjs';

/** @import { CheckRow, ManifestEntry, Project } from '../../packages/pxsig/src/types.js' */
/** @import { EnvRecord } from '../../packages/pxsig/src/types/env.js' */
/** @import { TerminalOptions } from '../../packages/pxsig/src/types/t2.js' */

/** The only kind of re-take, as `pxsig check --update --kind environment` names it. */
export const KIND = 'environment';
/** The `via` on each log line and in the batch name. */
export const VIA = 'screens-update';

/**
 * The re-take the arguments ask for: `update` and, when they cannot go together, why (exit 2).
 * @param {string[]} args
 * @returns {{ update: boolean, problem: string | null }}
 */
export function retakeFlags(args) {
  const update = args.includes('--update');
  const i = args.indexOf('--kind');
  const kind = i >= 0 ? (args[i + 1] ?? '') : null;
  if (!update) return { update, problem: kind == null ? null : '--kind goes with --update' };
  if (kind !== KIND)
    return {
      update,
      problem: `--update re-takes baselines for a new render environment only: give --kind ${KIND}`,
    };
  if (args.includes('--update-locks'))
    return { update, problem: '--update and --update-locks are separate runs: give one' };
  return { update, problem: null };
}

/**
 * Why this is not a person at a terminal (`pxsig check --update`'s rule), or null.
 * @param {TerminalOptions} [o]
 */
export const personProblem = (o) =>
  humanAtTerminal(o)
    ? null
    : `--update writes baselines without review: run it yourself in a terminal (${whyNotPerson(o)})`;

/**
 * Of a run's rows, the ones to re-take and the ones refused, each with why.
 * @param {CheckRow[]} rows
 * @returns {{ take: string[], refused: { id: string, why: string }[] }}
 */
export function retakeable(rows) {
  /** @type {string[]} */
  const take = [];
  /** @type {{ id: string, why: string }[]} */
  const refused = [];
  for (const r of rows) {
    if (r.skipped) continue;
    const why = r.error
      ? 'did not render'
      : r.new
        ? 'new: no baseline to re-take'
        : r.masksChanged || r.masksBlocked
          ? 'its masks changed'
          : !r.pass
            ? 'fails the gate'
            : r.envMatch !== 'mismatch' && r.envMatch !== 'unknown'
              ? null
              : '';
    if (why === '') take.push(r.id);
    else if (why) refused.push({ id: r.id, why });
  }
  return { take, refused };
}

/**
 * Re-take the run's environment-only entries; the exit code.
 * @param {object} o
 * @param {Project} o.P
 * @param {{ path: string }} o.run the run manifest
 * @param {ManifestEntry[]} o.entries
 * @param {CheckRow[]} o.rows the run's rows (lib/screens-engine.mjs)
 * @param {Record<string, EnvRecord>} o.current this run's render environments
 * @param {string[]} o.failures what failed in the run (changed screens, locks, findings, unstable)
 * @param {(m: string) => void} [o.log]
 * @param {(q: string) => Promise<string>} [o.prompt]
 * @param {(args: string[]) => string} [o.engine] the engine, its stdout (default: the verdicts' engine)
 * @returns {Promise<number>}
 */
export async function retake({
  P,
  run,
  entries,
  rows,
  current,
  failures,
  log = console.log,
  prompt = ask,
  engine = engineRunner(P),
}) {
  if (failures.length) {
    log(
      `[screens] --update refused, nothing written: the run is not environment-only (${failures.slice(0, 5).join('; ')}). Review those first.`
    );
    return 1;
  }
  const { take, refused } = retakeable(rows);
  for (const r of refused) log(`  not re-taken: ${r.id}: ${r.why}`);
  if (!take.length) {
    log(
      '[screens] --update: no entry passes with a baseline from another environment; nothing written'
    );
    return refused.length ? 1 : 0;
  }
  for (const id of take) log(`  re-take: ${id}`);
  const phrase = `UPDATE ${take.length} BASELINES`;
  const typed = await prompt(
    `--update --kind ${KIND} replaces ${take.length} baselines with this run's renders (they pass; only the environment differs). Type "${phrase}" to continue: `
  );
  if (typed !== phrase) {
    log('[screens] not confirmed: nothing was written');
    return 1;
  }
  const lock = await takeLock(P, { holder: 'screens-check --update' });
  try {
    const { res, written } = writeBaselines({
      P,
      engine,
      runPath: run.path,
      pngDir: P.store.latest,
      onlyFile: join(P.store.reports, '.retake.json'),
      entries,
      ids: take,
      current,
      via: VIA,
      kind: KIND,
      // The host's HEAD (screens-container.mjs): a worktree's git is not mounted in the container.
      gitHead: process.env.PXSIG_SCREENS_GIT_HEAD || undefined,
    });
    log(`[screens] baselines re-taken: ${written.length} · failed ${res.summary.failed}`);
    for (const e of res.errors) log(`  ${e}`);
    return res.summary.failed || refused.length ? 1 : 0;
  } finally {
    lock.release();
  }
}

/**
 * The engine the verdicts came from (PXSIG_LIVE_BIN), run as `pxsig check --update` runs it: exit 2
 * with a JSON answer is some entries failing, not the command.
 * @param {Project} P
 */
const engineRunner = (P) => (/** @type {string[]} */ args) => {
  const r = spawnSync(verdictEngine(process.env, P.rustBin), args, {
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
    cwd: P.workspaceRoot,
  });
  if (r.status === 2 && !String(r.stdout).trimStart().startsWith('{'))
    throw new Error(`pxsig ${args[0]} failed: ${r.stderr || r.stdout}`);
  return r.stdout;
};
