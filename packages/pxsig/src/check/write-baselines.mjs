/**
 * check/write-baselines.mjs — baselines written from renders nobody reviewed, after a person at a
 * terminal confirmed it: every old baseline snapshotted (`approve undo` puts it back), the engine's
 * `baseline` with each render's own environment, and one approval log line per baseline written.
 * `pxsig check --update` (check/update.mjs) and the pxsig repository's own screens
 * (scripts/lib/screens-retake.mjs, `--update --kind environment`) both write through it. The
 * callers ask the person first; this asks nothing.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { newBatch, record, snapshot } from '../lib/approvals.mjs';
import { reportsState } from '../lib/decisions.mjs';
import { jsonText } from '../lib/files.mjs';
import { byId } from '../lib/env.mjs';
/** @import { ManifestEntry, Project } from '../types.js' */
/** @import { EnvRecord } from '../types/env.js' */
/** @import { BaselineResult } from '../types/t4.js' */

/**
 * @param {object} o
 * @param {Project} o.P
 * @param {(args: string[]) => string | Promise<string>} o.engine runs the engine, its stdout (`baseline --json`)
 * @param {string} o.runPath the run manifest
 * @param {string} o.pngDir the renders, `<id>.png`
 * @param {string} o.onlyFile where the ids to write go for the engine
 * @param {ManifestEntry[]} o.entries the manifest's entries
 * @param {string[]} o.ids the entries to write, each with a render in `pngDir`
 * @param {Record<string, EnvRecord>} o.current the render environments, by browser
 * @param {string} o.via how the decision came, on each log line and in the batch name
 * @param {string | null} [o.kind] the kind on each log line (`environment`)
 * @param {boolean} [o.passed] every id passed the gate against the baseline it replaces: each
 *   line says so (`passed: true`), and keeps that baseline's review (lib/integrity/unreviewed.mjs)
 * @param {string | null} [o.reason] kept beside each line's ref when reports/ is git-ignored
 * @param {string[]} [o.allowMasks] the engine's `--allow-masks` arguments
 * @param {string} [o.gitHead] the HEAD each line logs, when the caller knows it better (a
 *   container that cannot read the checkout's git); read from the checkout otherwise
 */
export async function writeBaselines({
  P,
  engine,
  runPath,
  pngDir,
  onlyFile,
  entries,
  ids,
  current,
  via,
  kind = null,
  passed = false,
  reason = null,
  allowMasks = [],
  gitHead,
}) {
  const batch = newBatch(via);
  const entryOf = (/** @type {string} */ id) =>
    // `ids` are entries' ids (the callers select them from `entries`).
    /** @type {ManifestEntry} */ (entries.find((e) => e.id === id));
  const before = new Map(ids.map((id) => [id, snapshot(P, entryOf(id), batch).before]));
  writeFileSync(onlyFile, jsonText(ids));
  // Each baseline keeps the environment of its own render (its browser's), never of anything else.
  const envFile = join(P.store.reports, '.env-plan.json');
  writeFileSync(
    envFile,
    jsonText({
      envs: byId(current),
      byId: Object.fromEntries(
        ids
          .map(
            (id) =>
              /** @type {[string, string | undefined]} */ ([
                id,
                current[entryOf(id).browser ?? 'chromium']?.id,
              ])
          )
          .filter(([, v]) => v)
      ),
    })
  );
  let out;
  try {
    out = await engine([
      'baseline',
      '--manifest',
      runPath,
      '--png-dir',
      pngDir,
      '--root',
      P.workspaceRoot,
      '--only',
      `@${onlyFile}`,
      '--env',
      `@${envFile}`,
      ...allowMasks,
      '--json',
    ]);
  } finally {
    rmSync(envFile, { force: true });
  }
  // `pxsig baseline --json`.
  const res = /** @type {BaselineResult} */ (JSON.parse(out));
  // Only what the engine wrote is logged as approved: an id the run manifest lacks is a failure
  // (the engine skips it without a word, and an old .psig of it may still be there), as is one
  // whose .psig is not there.
  // The ids the run manifest has; null when it cannot be read (a caller's stand-in engine), and then
  // only the .psig decides.
  /** @type {Set<string> | null} */
  let inRun = null;
  try {
    const run = /** @type {{ stories?: { id: string }[] }} */ (
      JSON.parse(readFileSync(runPath, 'utf8'))
    );
    inRun = new Set((run.stories ?? []).map((e) => e.id));
  } catch {
    // no run manifest to read
  }
  const unwritten = ids.filter(
    (x) =>
      !(res.failedIds ?? []).includes(x) &&
      ((inRun && !inRun.has(x)) || !existsSync(resolve(P.workspaceRoot, entryOf(x).sig)))
  );
  if (unwritten.length) {
    res.failedIds = [...(res.failedIds ?? []), ...unwritten];
    res.errors = [...(res.errors ?? []), ...unwritten.map((x) => `${x}: not written`)];
  }
  const written = ids.filter((x) => !(res.failedIds ?? []).includes(x));
  // The counts as the caller prints them (`Wrote <stories - failed>`): the ids asked for.
  res.summary.stories = ids.length;
  res.summary.failed = ids.length - written.length;
  const state = reason ? reportsState(P) : null;
  const ignored = state?.ignored ?? false;
  /** @type {Map<string, BaselineResult['masksChanged'][number]>} */
  const masked = new Map((res.masksChanged ?? []).map((m) => [m.id, m]));
  for (const id of written)
    record(P, entryOf(id), {
      batch,
      via,
      reason,
      ignored,
      kind,
      passed,
      masks: masked.get(id) ?? null,
      before: before.get(id),
      gitHead,
    });
  return { res, written, batch, ignored, state };
}
