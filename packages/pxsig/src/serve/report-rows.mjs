/**
 * serve/report-rows.mjs — check.json as the server rewrites it: a decision's or a re-check's rows
 * merged in and recounted, and rows of entries no longer in the manifest dropped.
 */
import { readJson, writeJson } from '../lib/files.mjs';
import { dropStaleRows, summarize, withGate } from '../lib/rows.mjs';
import { envSummary } from '../lib/env.mjs';
import { driftSummary, warnAt } from '../lib/drift.mjs';
import { EnforcementError, resolveEnforcement } from '../lib/enforcement.mjs';
import { rowWithCauses } from '../lib/mask-words.mjs';
/** @import { CheckRow, EnvRecord } from '../types.js' */
/** @import { CheckReport, CheckTiming } from '../types/t5.js' */
/** @import { ServeContext } from '../types/serve.js' */
/** @import { ProjectState } from './projects.mjs' */
/** @typedef {{ check: CheckReport, dropped: string[] }} Written */

/**
 * Rewrite check.json's rows with `mut` (null keeps a row), add `fresh` rows it lacks, recount.
 * @param {ProjectState} S
 * @param {(row: CheckRow) => CheckRow | null | undefined} mut
 * @param {Map<string, CheckRow>} [fresh]
 * @param {CheckTiming | null} [timing]
 * @param {Record<string, EnvRecord> | null} [envs]
 * @param {Record<string, unknown> | null} [keys] top-level keys a compared check sets (`affected`, `react`)
 * @param {string | null} [sentGate] the runtime gate the check's request gave (`recordedGate`): what
 *   a re-check records instead of the server's own
 * @returns {Written} the report as written, and the ids of the rows it dropped
 */
export function updateCheckRows(
  S,
  mut,
  fresh = new Map(),
  timing = null,
  envs = null,
  keys = null,
  sentGate = null
) {
  // Whether the project's run manifest loaded (one that failed holds only `stories`).
  const M = S.manifest;
  const loaded = M.gate !== undefined;
  // check.json is this server's (or a CLI check's) own file; one the server creates gets the
  // manifest keys check/report.mjs writes, but the gate (below).
  const check = /** @type {CheckReport | null} */ (readJson(S.checkPath, null)) ?? {
    generatedAt: new Date().toISOString(),
    project: S.name,
    ...(loaded ? { manifest: { grid: M.grid, modes: M.modes, defaultMode: M.defaultMode } } : {}),
    summary: {},
    rows: [],
  };
  // Every environment a row names (lib/env.mjs), by id: the fresh rows' and their baselines'.
  if (envs) check.envs = { ...check.envs, ...envs };
  if (keys) Object.assign(check, keys);
  // A check of every entry (`timing` is set only then) records the gate it ran with (Help › Gate
  // reads it). A partial server re-check or a decision leaves it; the CLI check records it on every
  // run. Not when the project's manifest did not load.
  if (timing && loaded)
    check.manifest = withGate(M, /** @type {Record<string, unknown>} */ (check.manifest ?? {}));
  const seen = new Set(check.rows.map((r) => r.id));
  check.rows = check.rows.map((r) => mut(r) ?? r);
  // Entries added after the last full check have no row yet: append them, or their verdicts are
  // computed and silently dropped.
  const add = [...fresh.values()].filter((r) => !seen.has(r.id));
  if (add.length) {
    const order = new Map(S.manifest.stories.map((e, i) => [e.id, i]));
    check.rows = [...check.rows, ...add].sort(
      (a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9)
    );
  }
  const dropped = S.runPath ? dropStaleRows(check, S.manifest) : [];
  if (dropped.length)
    console.log(`[serve] ${S.name}: dropped ${dropped.length} rows no longer in the manifest`);
  // Timings describe one run: a full re-check replaces them; a partial one leaves the last full
  // run's (the Duration card and Diagnostics read them against `checked`).
  // The runtime counts are present only while a row has `runtime`: recounted, never carried over.
  // A re-check records the runtime gate it ran with (the one `pxsig check` sent, else the server's
  // own); a decision keeps the last check's. One key for every row: the latest check's gate.
  const { runtimeErrors: _e, runtimeWarnings: _w, runtimeGate: lastGate, ...last } = check.summary;
  const counted = summarize(check.rows);
  const runtimeGate =
    counted.runtimeErrors === undefined
      ? undefined
      : fresh.size
        ? (sentGate ?? serverGate(S))
        : lastGate;
  check.summary = {
    ...last,
    ...counted,
    ...(runtimeGate ? { runtimeGate } : {}),
    ...envSummary(check.rows, check.envs ?? {}),
    ...driftSummary(check.rows, warnAt(S.P.config)),
    ...timing,
  };
  if (!check.summary.envMismatch) delete check.summary.envFields;
  // New verdicts move the report's time ("Last check"); `fullCheckAt` keeps when every entry was
  // last checked together, which is what integrity's "absent from the last full check" means.
  if (fresh.size) {
    const now = new Date().toISOString();
    check.fullCheckAt = timing ? now : (check.fullCheckAt ?? check.generatedAt);
    check.generatedAt = now;
  }
  S.quietUntil = Date.now() + 800;
  writeJson(S.checkPath, check);
  return { check, dropped };
}

/**
 * The runtime gate a server re-check runs with: the project's (PXSIG_ENFORCEMENT applies), or
 * `enforce`, its default, when PXSIG_ENFORCEMENT does not resolve, the only setting that can fail
 * here (the server passes no flags, and an invalid enforcement block stops the project's load):
 * said on the server's log with why, as `pxsig check` says it before it stops.
 * @param {ProjectState} S
 */
export function serverGate(S) {
  try {
    return resolveEnforcement(S.P).gates.runtime;
  } catch (e) {
    if (!(e instanceof EnforcementError)) throw e;
    console.error(`[serve] ${S.name}: ${e.message}; the runtime gate is recorded as enforce`);
    return 'enforce';
  }
}

/** The runtime gate's settings, strictest last. */
export const RUNTIME_GATES = /** @type {const} */ (['off', 'warn', 'enforce']);

/**
 * The runtime gate a check's request gave (`runtimeGate` in `POST /__pxsig/check`: the gate
 * `pxsig check` resolved from its flags, environment and config), as a re-check records it: as
 * sent when it is as strict as the server's own or stricter, or when a person sent it (the CLI's
 * token, which `pxsig check` sends with a person's `--warn`, or the dashboard link); else null, and
 * the server records its own, so a script or an assistant posting without the CLI's token or the
 * link cannot record a weaker gate than the server's. Nothing sent: null.
 * @param {unknown} sent already checked to be one of `RUNTIME_GATES` (the route refuses others)
 * @param {{ person: boolean, own: string }} by `own`: the server's gate (`serverGate`)
 * @returns {string | null}
 */
export function recordedGate(sent, { person, own }) {
  const rank = (/** @type {unknown} */ g) => RUNTIME_GATES.indexOf(/** @type {never} */ (g));
  if (rank(sent) < 0) return null;
  return person || rank(sent) >= rank(own) ? /** @type {string} */ (sent) : null;
}

/**
 * What a decision's `review` event carries about check.json, so an open page patches its data
 * instead of fetching all of it again: the entry's rewritten row (with its causes, `rowWithCauses`)
 * and the recounted summary. Empty when check.json was not rewritten; `refetch` when rows were
 * dropped too (the page reloads).
 * @param {Written | null} written
 * @param {string} id
 * @returns {{ row?: CheckRow | null, summary?: CheckReport['summary'], refetch?: true }}
 */
export function checkPatch(written, id) {
  if (!written) return {};
  if (written.dropped.length) return { refetch: true };
  const row = written.check.rows.find((r) => r.id === id);
  return { row: row ? rowWithCauses(row) : null, summary: written.check.summary };
}

/**
 * Drops check rows for entries no longer in the manifest (a story removed on another branch), on
 * start and whenever the manifest is reloaded. Only with the store lock and a manifest that loaded.
 * @param {ServeContext} srv
 * @param {ProjectState} S
 */
export function pruneStaleRows(srv, S) {
  if (!S.lock || !S.runPath) return;
  const check = /** @type {CheckReport | null} */ (readJson(S.checkPath, null));
  if (!check) return;
  const dropped = dropStaleRows(check, S.manifest);
  if (!dropped.length) return;
  S.quietUntil = Date.now() + 800;
  writeJson(S.checkPath, check);
  console.log(
    `[serve] ${S.name}: dropped ${dropped.length} rows no longer in the manifest (${dropped.slice(0, 3).join(', ')}${dropped.length > 3 ? ', …' : ''})`
  );
  srv.broadcast('data', { project: S.name });
}
