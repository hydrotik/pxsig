/**
 * serve/checks.mjs — on-demand checks (dashboard, addon, watch): the queue, with names the manifest
 * lacks registered first, and the run that renders, checks and merges the rows into check.json.
 * A run reports its progress (`check` events, `progress`), can count React renders (Measure
 * renders) and can be cancelled (`check/cancel`): the entries rendered by then keep their new
 * results, the others their last ones. A suite's check (serve/suites.mjs) runs here too, against
 * its manifest and into its report, one run at a time with the project's.
 */
import { join } from 'node:path';
import { browserPool, renderStories, STORYBOOK_ERROR } from '../lib/capture.mjs';
import { fontsOf } from '../lib/fonts-used.mjs';
import { annotateRow, byId, envConfig } from '../lib/env.mjs';
import { readA11yBaseline, readJson } from '../lib/files.mjs';
import { keepOnDisk } from '../lib/kept-decisions.mjs';
import { envPlan } from '../lib/text/env-plan.mjs';
import { fetchStoryIndex, loadStoryIndex } from '../lib/integrity.mjs';
import { defaultHooks, registerNamed } from '../lib/repair.mjs';
import { buildRow, failedText, failingRows, stampRenders, storybookBroken } from '../lib/rows.mjs';
import { PXSIG_VERSION } from '../lib/workspace.mjs';
import { scheduleIntegrity } from './integrity.mjs';
import { httpError } from './http.mjs';
import { needLock } from './projects.mjs';
import { baseOf, nextQueued, suiteTag } from './suites.mjs';
import { busy, serialise } from './serialise.mjs';
import { rejectionsAfterCheck } from './rejections.mjs';
import { recordedGate, serverGate, updateCheckRows } from './report-rows.mjs';
import { compareKeys, queueBatch, startCompare, takeBatch } from './check-compare.mjs';
import { historyExtra } from '../check/react.mjs';
/**
 * @import { CheckReport, Enqueued, RequestBody, SetupError } from '../types/t5.js'
 */
/** @import { CheckRow } from '../types.js' */
/** @import { ServeContext } from '../types/serve.js' */
/** @import { ProjectState } from './projects.mjs' */
/** @import { Compare } from './check-compare.mjs' */

/**
 * @param {ProjectState} S
 * @param {ServeContext} srv
 */
export async function runChecks(srv, S) {
  if (S.running || !S.queued.size) return S.running;
  // One batch: the checks queued with the same ref (or files), or with neither.
  const batch = takeBatch(S);
  let ids = batch.ids;
  // What this run compares with (`since` / `changed`, serve/check-compare.mjs).
  const compare = batch.compare;
  S.checking = new Set(ids);
  // Measure renders asked for this run; a check queued after it waits for the next run.
  const renders = S.measure;
  S.measure = false;
  const cancel = new AbortController();
  S.cancel = cancel;
  const { P } = S;
  const seq = ++S.runs;
  S.running = (async () => {
    const t0 = performance.now();
    srv.broadcast('check', {
      project: S.name,
      ...suiteTag(S),
      state: 'running',
      ids,
      ...(renders ? { renders: true } : {}),
    });
    try {
      // The manifest as the check starts, before the route answers 202 (as a check always read it).
      S.reload();
      // After the decisions already in the project's chain (serve/serialise.mjs): an approval
      // whose capture is under way, or the undo that queued this check, finishes before anything
      // renders, so the render is judged against the baseline it leaves; then the manifest again,
      // as that decision left it. A decision sent after this point does not wait for the render; an
      // approval of an entry being checked is refused (409).
      if (busy(S.reviewPath)) {
        await serialise(S.reviewPath, () => Promise.resolve());
        S.reload();
      }
      // The manifest stopped loading since these ids were queued: say why, render nothing.
      // Rejected rather than thrown: it lands after `S.running` is set, so `finally` clears it.
      if (!S.runPath)
        await Promise.reject(
          Object.assign(
            new Error(`setup error: the manifest did not load — ${S.error}. Nothing was rendered.`),
            { setup: true }
          )
        );
      const manifest = S.manifest;
      const asked = new Set(ids);
      const entries = manifest.stories.filter((e) => asked.has(e.id));
      // An a11y.json that cannot be read fails the check before anything renders (read again after
      // the renders, for the decisions made meanwhile).
      readA11yBaseline(P, null);
      // Guard: a broken Storybook index makes every render its error page. Refuse, record nothing.
      const idx = await fetchStoryIndex(manifest.baseUrl);
      if (!idx.healthy)
        throw Object.assign(
          new Error(
            `setup error: ${idx.reachable ? "Storybook's story index is broken" : 'Storybook is not reachable'} — ${idx.error}. Nothing was rendered.`
          ),
          { setup: true }
        );
      // A compared check: the analysis (and `affected`) run while the entries render.
      const comparing = compare ? startCompare(srv, S, compare) : null;
      srv.pool ??= browserPool(P);
      const concurrency = Math.min(8, entries.length);
      const envCfg = envConfig(P.config);
      const engineVersion = await srv
        .rust('ping', {})
        .then((p) => p.version ?? null)
        .catch(() => null);
      const current = await srv.pool.envs(
        entries.map((e) => e.browser ?? 'chromium'),
        { fontProbe: envCfg.fontProbe, pxsig: PXSIG_VERSION, engine: engineVersion }
      );
      let tick = 0;
      const rendered = await renderStories(srv.pool, entries, P.store.latest, {
        ...manifest,
        concurrency,
        project: P,
        a11y: true,
        // Measure renders counts them also when `react.renders` is off (never when React is).
        ...(renders ? { renders: true } : {}),
        signal: cancel.signal,
        // At most four progress events a second, and the last one.
        onEntry(done) {
          if (done < entries.length && Date.now() - tick < 250) return;
          tick = Date.now();
          srv.broadcast('check', {
            project: S.name,
            ...suiteTag(S),
            state: 'progress',
            done,
            total: entries.length,
          });
        },
      });
      const { wallMs, reloads } = rendered;
      // Cancelled: only the entries rendered by then are checked and recorded.
      const results = rendered.results.filter(Boolean);
      const cancelled = cancel.signal.aborted;
      if (cancelled) {
        const done = new Set(results.map((r) => r.id));
        ids = ids.filter((id) => done.has(id));
      }
      if (cancelled && !ids.length) {
        console.log(`[serve] ${S.name}: check cancelled before any entry was rendered`);
        srv.broadcast('check', {
          project: S.name,
          ...suiteTag(S),
          state: 'cancelled',
          ids,
          done: 0,
          total: entries.length,
        });
        return;
      }
      const sbErrors = results.filter((r) => r.error?.startsWith(STORYBOOK_ERROR));
      if (storybookBroken(sbErrors.length, results.length))
        throw Object.assign(
          new Error(
            `setup error: ${sbErrors.length} of ${results.length} renders hit Storybook's error page (${/** @type {string} */ (sbErrors[0].error).slice(STORYBOOK_ERROR.length).trim()}). Nothing was recorded.`
          ),
          { setup: true }
        );
      if (manifest.trim)
        await srv.rust('trim', {
          dir: P.store.latest,
          only: ids,
          pad: manifest.trim.pad ?? 16,
          tolerance: manifest.trim.tolerance ?? 8,
        });
      const compared = comparing ? await comparing : null;
      const extra = compared ? historyExtra(compared.run, results) : null;
      const res = await srv.rust('check', {
        manifest: S.runPath,
        pngDir: P.store.latest,
        root: P.workspaceRoot,
        only: ids,
        outDir: P.store.diffLatest,
        cache: join(P.store.cache, 'check'),
        // Re-checks are runs too: the History tab and pxsig_history read this.
        history: join(P.store.reports, 'history.ndjson'),
        // Each render's environment: text records are compared only within one.
        env: envPlan(entries, current),
        ...(extra ? { historyExtra: extra } : {}),
      });
      for (const g of res.summary.identicalRenders ?? [])
        console.error(
          `[serve] ${S.name}: ${g.count} failing entries rendered the same image (${g.ids.slice(0, 3).join(', ')}…): marked as errors, nothing to approve`
        );
      const rustRows = new Map(res.results.map((r) => [r.id, r]));
      // Render counts: when, and the counts of the row each one replaces.
      const before = new Map(
        /** @type {CheckReport} */ (readJson(S.checkPath, { rows: [] })).rows.map((r) => [r.id, r])
      );
      const at = new Date().toISOString();
      const byRender = new Map(results.map((r) => [r.id, r]));
      const a11yBase = readA11yBaseline(P, null);
      const envs = { ...res.baselineEnvs, ...byId(current) };
      const fresh = new Map(
        entries
          .filter((e) => byRender.has(e.id))
          .map((e) => [
            e.id,
            stampRenders(
              annotateRow(buildRow(e, rustRows.get(e.id), byRender.get(e.id), a11yBase, manifest), {
                current,
                envs,
                ignore: envCfg.ignore,
                fonts: fontsOf(P, e, byRender.get(e.id)),
              }),
              before.get(e.id),
              at
            ),
          ])
      );
      await keepDecisions(
        S,
        entries,
        ids.map((id) => [id, fresh.get(id)])
      );
      const full = !cancelled && entries.length === manifest.stories.length;
      const timing = full
        ? {
            concurrency,
            renderWallMs: wallMs,
            pageLoads: reloads,
            rustEngineMs: res.summary.elapsedMs,
            totalMs: performance.now() - t0,
          }
        : null;
      // A compared run sets `affected` and `react`; a full one without a ref clears them, as a
      // full check without --since writes none; a partial one leaves the last compared run's.
      const keys = compared
        ? compareKeys(compared)
        : full
          ? { affected: null, react: undefined }
          : null;
      updateCheckRows(S, (r) => fresh.get(r.id), fresh, timing, envs, keys, batch.gate);
      // Open rejections outlive the decisions dropped above: a pass closes one, else it gains the check.
      rejectionsAfterCheck(srv, S, fresh.values());
      const failing = failingRows(fresh.values());
      const failed = failing.length;
      console.log(
        `[serve] ${S.name}: re-checked ${ids.length} entries · ${failedText(failing)} · ${((performance.now() - t0) / 1000).toFixed(1)} s (Rust ${res.summary.elapsedMs.toFixed(0)} ms)`
      );
      srv.broadcast('check', {
        project: S.name,
        ...suiteTag(S),
        state: cancelled ? 'cancelled' : 'done',
        ids,
        failed,
        ms: performance.now() - t0,
        ...(cancelled ? { done: ids.length, total: entries.length } : {}),
      });
      srv.broadcast('data', { project: S.name, ...suiteTag(S) });
    } catch (e) {
      // What a check throws is an Error: a setup error carries `setup`.
      console.error(`[serve] ${S.name}: check failed: ${/** @type {SetupError} */ (e).message}`);
      S.lastFailure = {
        seq,
        error: /** @type {SetupError} */ (e).message,
        setup: !!(/** @type {SetupError} */ (e).setup),
        ids: ids.length,
        at: new Date().toISOString(),
      };
      srv.broadcast('check', {
        project: S.name,
        ...suiteTag(S),
        state: 'error',
        ids,
        error: /** @type {SetupError} */ (e).message,
        setup: !!(/** @type {SetupError} */ (e).setup),
      });
    } finally {
      S.running = null;
      S.checking = null;
      S.cancel = null;
      // The next queued check, of this state, its project or a suite (serve/suites.mjs).
      const next = nextQueued(S);
      if (next) void runChecks(srv, next);
      else scheduleIntegrity(srv, baseOf(S), 'check', 0);
    }
  })();
  return S.running;
}

/**
 * The review files after a check, after the project's decisions before it (serve/serialise.mjs):
 * the decisions it keeps on the entries it rendered (lib/kept-decisions.mjs). Read and written in
 * the chain, so a decision under way (an approval awaiting its capture) cannot write back a record
 * the check dropped.
 * @param {ProjectState} S
 * @param {{ id: string, sig: string }[]} entries the entries the check rendered
 * @param {[string, CheckRow | undefined][]} rows entry id → its new row
 */
export const keepDecisions = (S, entries, rows) =>
  serialise(S.reviewPath, () =>
    Promise.resolve().then(() => {
      const notKept = keepOnDisk(
        { reports: S.P.store.reports, a11y: S.P.store.a11y, root: S.P.workspaceRoot },
        entries,
        rows
      );
      if (notKept) console.error(`[serve] ${S.name}: ${notKept}`);
    })
  );

/**
 * Queue a check. Names (ids or stories) the manifest does not have are registered first when
 * Storybook is healthy (NEW entries, no signature), so checking a new story is one request;
 * anything that cannot be registered comes back in `skipped`, with why. A suite's state (`S`
 * from serve/suites.mjs) queues from the suite's manifest and registers nothing: a name it lacks
 * is skipped, and a manifest that did not load is 409.
 * @param {ServeContext} srv
 * @param {ProjectState} S
 * @param {RequestBody} body `{ ids?, story?, stories?, all?, via? }`
 * @param {Compare | null} [compare] `since` / `changed`, checked (serve/check-compare.mjs)
 * @param {{ person?: boolean }} [by] whether a person sent it (the gate it gives is recorded then,
 *   even when weaker than the server's: serve/report-rows.mjs `recordedGate`)
 * @returns {Promise<Enqueued>}
 */
export async function enqueue(srv, S, body, compare = null, { person = false } = {}) {
  needLock(srv, S);
  // Select against the manifest on disk: entries added since the server started (or since the
  // last check) would otherwise be dropped as unknown. A running check keeps the one it started with.
  if (!S.running) S.reload();
  /** @param {unknown} v */
  const asked = (v) =>
    Array.isArray(v) ? v.filter((/** @type {unknown} */ x) => typeof x === 'string') : [];
  const ids = new Set(asked(body.ids));
  const stories = new Set([
    ...asked(body.stories),
    ...(typeof body.story === 'string' ? [body.story] : []),
  ]);
  // Entry ids and story ids of the manifest, by name.
  const names = new Set(S.manifest.stories.flatMap((e) => [e.id, e.story ?? e.id]));
  const unknown = [...new Set([...ids, ...stories])].filter((n) => !names.has(n));
  /** @type {Awaited<ReturnType<typeof registerNamed>>} */
  let registered = { added: [], stories: [], skipped: [] };
  // A suite's entries come from its manifest (`pxsig manifest --suite`): nothing is registered.
  if (S.suite) {
    if (S.error) throw httpError(409, `suite ${S.suite}: ${S.error}`);
    if (!body.all)
      registered.skipped = unknown.map((name) => ({
        name,
        why: `not in suite ${S.suite}'s manifest`,
      }));
  } else if (unknown.length && !body.all) {
    const index = await loadStoryIndex(S.ctx);
    registered = await registerNamed(S.ctx, unknown, {
      index,
      harvest: defaultHooks(S.ctx).harvest,
      via:
        typeof body.via === 'string'
          ? body.via.replace(/[^\w-]/g, '').slice(0, 20) || 'server'
          : 'server',
    });
    if (registered.added.length) {
      S.reload();
      console.log(
        `[serve] ${S.name}: registered ${registered.stories.join(', ')} (${registered.added.length} NEW entries) to check them`
      );
    }
    for (const story of registered.stories) stories.add(story);
  }
  for (const e of S.manifest.stories) if (body.all || stories.has(e.story ?? e.id)) ids.add(e.id);
  // After any registration above: S.manifest may have been reloaded.
  const inManifest = new Set(S.manifest.stories.map((e) => e.id));
  const queued = [...ids].filter((id) => inManifest.has(id));
  // In the batch of what they compare with: the run that takes it compares with that alone.
  // The server's own gate is queued as null, so a check that sends it shares a batch with a
  // re-check that sends none.
  const own = body.runtimeGate === undefined ? null : serverGate(S);
  const gate = own && recordedGate(body.runtimeGate, { person, own });
  queueBatch(S, queued, compare, gate === own ? null : gate);
  // Measure renders: the run that takes these counts React renders.
  if (body.renders === true && queued.length) S.measure = true;
  void runChecks(srv, S);
  if (registered.added.length) scheduleIntegrity(srv, baseOf(S), 'registered', 0);
  return { queued, registered: registered.added, skipped: registered.skipped };
}
