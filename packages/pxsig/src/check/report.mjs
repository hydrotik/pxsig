/**
 * check/report.mjs — stages 5 and 6: new a11y violations, one row per entry (checked, or carried
 * from the last report), the summary, check.json, summary.md, junit.xml, SARIF, the integrity line,
 * the readiness log and the exit code. Always exits.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  loadStoryIndex,
  oneLine,
  reconcile,
  resolveContext,
  writeLedger,
} from '../lib/integrity.mjs';
import { appendedSince, changedByRoute } from '../lib/approvals.mjs';
import { reportsIgnored } from '../lib/decisions.mjs';
import { afterCheck } from '../lib/rejections.mjs';
import { engineDiff, refreshPackets } from '../lib/rejections/packet.mjs';
import {
  buildRow,
  failedLine,
  failedText,
  failingRows,
  stampRenders,
  summarize,
  withGate,
} from '../lib/rows.mjs';
import { readA11yBaseline, writeJson } from '../lib/files.mjs';
import { keepOnDisk } from '../lib/kept-decisions.mjs';
import { FONTS_USED, fontsOf, NEW_TEXT_FALLBACK } from '../lib/fonts-used.mjs';
import { annotateRow, byId, envLine, envSummary } from '../lib/env.mjs';
import { driftLine, driftSummary, warnAt } from '../lib/drift.mjs';
import { PXSIG_VERSION } from '../lib/workspace.mjs';
import {
  appendReadiness,
  checkCounts,
  checkFindings,
  lastLine,
  outcome,
  readinessTally,
  reportBlock,
} from '../lib/enforcement.mjs';
import { sarifLog, sarifWrote, writeSarifLog } from '../lib/sarif.mjs';
import { gitHead } from './via-server.mjs';
import { reactBlock, reactLines, reactSarif } from './react.mjs';
import { runtimeLines, runtimeText } from '../lib/runtime.mjs';
/** @import { CheckSetup } from './setup.mjs' */
/** @import { Selection } from './select.mjs' */
/** @import { Prepared } from './prepare.mjs' */
/** @import { Rendered } from './render.mjs' */
/** @import { Compared } from './compare.mjs' */
/** @import { CheckRow } from '../types.js' */
/** @import { CheckReport } from '../types/t4.js' */
/** @import { ReactRun } from '../types/react.js' */

/**
 * @param {CheckSetup} S
 * @param {Selection} sel
 * @param {Prepared} prep
 * @param {Rendered} run
 * @param {Compared} cmp
 * @param {{ t0: number, retryMs: number, react?: ReactRun | null }} times and the compiler analysis
 * @returns {Promise<never>}
 */
export async function report(S, sel, prep, run, cmp, { t0, retryMs, react = null }) {
  const { P, reports, outName, manifest, concurrency, enf, suite, str, rust, rel } = S;
  const written = S.steps.step('Writing the report');
  const { modes, selected, affectedIds, only, affected } = sel;
  const { current, envCfg, envRefused, strictEnv, fence, sbIndex, lock } = prep;
  const { render, wallMs, reloads } = run;
  const { rustRes, rows, rc } = cmp;
  // --- 5. a11y: new violations against the a11y baseline ------------------------------------------
  // a11y.json, as pxsig writes it.
  const a11yBase = readA11yBaseline(P, null);

  // --- 6. report -------------------------------------------------------------------------------------------
  // The last check.json this check (or the server) wrote.
  const checkedAt = new Date().toISOString();
  const previous = existsSync(join(reports, `${outName}.json`))
    ? /** @type {CheckReport} */ (
        JSON.parse(readFileSync(join(reports, `${outName}.json`), 'utf8'))
      )
    : null;
  /** @type {Map<string, CheckRow>} */
  const prevRows = new Map((previous?.rows ?? []).map((r) => [r.id, r]));
  // Every environment a row names (this run's, its baselines', carried rows'), by id.
  const envs = { ...previous?.envs, ...rustRes.baselineEnvs, ...byId(current) };
  const out = manifest.stories
    .filter((e) => (modes ? modes.includes(e.mode ?? manifest.defaultMode) : true))
    .map((e) => {
      if (!selected.has(e.id)) {
        const p = prevRows.get(e.id);
        // Left out because the import graph says no edit since the ref can change it (--since / --changed).
        const unaffected =
          affectedIds != null &&
          !affectedIds.has(e.id) &&
          (!only || only.includes(e.id) || only.includes(e.story));
        // Carry the whole previous row (verdict time included) so its age stays visible.
        if (p)
          return {
            ...p,
            skipped: true,
            inherited: true,
            ...(unaffected ? { unaffected: true } : {}),
          };
        // No previous row: an unaffected entry with a baseline is `skipped-unaffected` (ok, unverified);
        // anything else is `inherited: false`, which the integrity ledger reports as never-checked.
        if (unaffected && existsSync(resolve(P.workspaceRoot, e.sig)))
          return {
            id: e.id,
            story: e.story,
            mode: e.mode,
            state: e.state,
            skipped: true,
            pass: true,
            metrics: null,
            inherited: false,
            unaffected: true,
            note: 'skipped-unaffected',
          };
        return {
          id: e.id,
          story: e.story,
          mode: e.mode,
          state: e.state,
          skipped: true,
          pass: true,
          metrics: null,
          inherited: false,
        };
      }
      const row = annotateRow(
        buildRow(e, rows.get(e.id), render.get(e.id), a11yBase, manifest, null),
        { current, envs, ignore: envCfg.ignore, fonts: fontsOf(P, e, render.get(e.id)) }
      );
      // Render counts: when, and the counts of the row this one replaces.
      return stampRenders(row, prevRows.get(e.id), checkedAt);
    });
  const checked = out.filter((r) => !r.skipped);
  // The approval log lines this range added (docs/agents.md): `--since` only, where a merge base is known.
  const approvalsInRange = (() => {
    if (!affected?.mergeBase) return null;
    const a = appendedSince(P, affected.mergeBase);
    if (a.rewritten) return { rewritten: true };
    const c = changedByRoute(a.lines);
    return c.total ? c : null;
  })();
  const summary = summarize(out, {
    concurrency,
    renderWallMs: wallMs,
    pageLoads: reloads,
    rustEngineMs: rustRes.summary.elapsedMs,
    rustProcessMs: rc.ms,
    retryMs,
    affected: affected
      ? `${affected.ids.length} affected of ${manifest.stories.length} (${affected.reason})`
      : null,
    // When baselines changed in the range: how each was approved, and any assistant marker.
    ...(approvalsInRange ? { approvals: approvalsInRange } : {}),
    // Only when the fail-safe fired: summary.md names the first path and its class (docs/ci.md).
    ...(affected?.failSafe?.length
      ? {
          selectAll: {
            entries: affected.ids.length,
            path: affected.failSafe[0].path,
            class: affected.failSafe[0].class,
            why: affected.failSafe[0].why,
            more: affected.failSafe.length - 1,
          },
        }
      : {}),
    // The runtime gate's setting, beside its counts, for summary.md and junit.xml (pxsig report).
    ...(checked.some((r) => r.runtime)
      ? { runtimeGate: /** @type {NonNullable<typeof enf>} */ (enf).gates.runtime }
      : {}),
    ...envSummary(out, envs),
    ...driftSummary(out, warnAt(P.config)),
    totalMs: performance.now() - t0,
  });
  const now = new Date().toISOString();
  // When every entry was last checked together (integrity's "last full check"); a partial run keeps the last one.
  const fullCheckAt =
    checked.length === out.length ? now : (previous?.fullCheckAt ?? previous?.generatedAt ?? null);
  const usedEnvs = new Set(out.flatMap((r) => [r.env, r.baselineEnv]).filter(Boolean));
  // Warn mode: what each gate would fail on, and the exit this run takes.
  const found = checkFindings(out);
  if (envRefused)
    found.push({
      gate: 'env',
      exit: 2,
      count: envRefused.count,
      what: 'baselines from a different environment (--strict-env)',
    });
  // A font swap is known only once rendered: --strict-env fails it here (fonts-used.mjs).
  const swapped = strictEnv ? checked.filter((r) => r.envDiff?.includes(FONTS_USED)).length : 0;
  if (swapped)
    found.push({
      gate: 'env',
      exit: 2,
      count: swapped,
      what: 'renders drawn in other fonts than their baselines (--strict-env)',
    });
  // `enf` is null only under --update, which exited above.
  const gated = outcome(/** @type {NonNullable<typeof enf>} */ (enf), found);
  const enforcement = reportBlock(/** @type {NonNullable<typeof enf>} */ (enf), gated);
  // Alerts only: nothing reads it back to decide anything.
  const reactJson = reactBlock(react);
  const report = {
    generatedAt: now,
    fullCheckAt,
    project: P.name,
    suite,
    manifest: {
      // The gate and whether new baselines get a detail channel, for Help › Gate.
      ...withGate(manifest, { grid: manifest.grid }),
      modes: manifest.modes,
      defaultMode: manifest.defaultMode,
    },
    summary,
    affected,
    ...(reactJson ? { react: reactJson } : {}),
    envs: Object.fromEntries(Object.entries(envs).filter(([id]) => usedEnvs.has(id))),
    ...(enforcement ? { enforcement, git: { head: gitHead(P) } } : {}),
    rows: out,
  };
  fence();
  writeJson(join(reports, `${outName}.json`), report);
  // A fresh verdict replaces a decision on the old one, except a person's approval, review or
  // accept whose bytes are unchanged (lib/kept-decisions.mjs); an entry this run did not render keeps its
  // decision with its carried row, and one gone from the manifest loses it. Open rejections
  // outlive the decisions (lib/rejections.mjs): a pass closes one, else it gains the check.
  if (outName === 'check') {
    // The suites' entries (read before the check rendered: check/setup.mjs) are not gone: their
    // decisions and open rejections stay.
    const suites = S.suiteEntries;
    const notKept = keepOnDisk(
      { reports, a11y: P.store.a11y, root: P.workspaceRoot },
      [...manifest.stories, ...suites],
      out.filter((r) => selected.has(r.id)).map((r) => [r.id, r]),
      // A suite's manifest is not the main one (`--suite <name> --out check`): an entry missing
      // from it is not gone.
      { manifest: !suite }
    );
    if (notKept) console.error(`[check] ${notKept}`);
    // A suite's manifest is not the main one: an entry outside it has not left the manifest.
    const known = suite ? null : new Set([...manifest.stories, ...suites].map((e) => e.id));
    const after = afterCheck(P, out, { known });
    if (after.notUpdated) console.error(`[check] ${after.notUpdated}`);
    // The packets of the rejections still open, refreshed with this run's renders (no path logged).
    if (after.checked.length)
      try {
        for (const p of await refreshPackets(P, after, {
          diff: engineDiff(P.rustBin),
          ignored: reportsIgnored(P),
          rows: out,
          entries: manifest.stories,
        }))
          if (p.error)
            console.error(`[check] packet of ${p.id}: ${p.record?.packetError ?? 'not written'}`);
      } catch (e) {
        // rejections.json cannot be read: the rejections stand as they are.
        console.error(`[check] packets not written: ${/** @type {Error} */ (e).message}`);
      }
  }
  const link = str('link-base');
  const sfx = outName === 'check' ? '' : `-${outName.replace(/^check-/, '')}`;
  await rust(
    [
      'report',
      '--input',
      join(reports, `${outName}.json`),
      '--format',
      'markdown',
      '--out',
      join(reports, `summary${sfx}.md`),
      ...(link ? ['--link-base', link] : []),
    ],
    { allowFail: false }
  );
  await rust(
    [
      'report',
      '--input',
      join(reports, `${outName}.json`),
      '--format',
      'junit',
      '--out',
      join(reports, `junit${sfx}.xml`),
    ],
    { allowFail: false }
  );
  written.done('Wrote the report');

  const envMsg = envLine(summary, summary.checked);
  if (envMsg) console.log(`[check] ${envMsg}`);
  const fallbacks = checked.filter((r) => r.envFontsUsed?.newText).length;
  if (fallbacks)
    console.log(
      `[check] env: ${fallbacks} of ${summary.checked} entries drew new text in a system fallback font (${NEW_TEXT_FALLBACK}): information, not a different environment`
    );
  if (swapped)
    console.log(
      `[check] env: ${swapped} renders drew their text in other fonts than their baselines; --strict-env fails the run (exit 2)`
    );
  const driftMsg = driftLine(summary.drift);
  if (driftMsg) console.log(`[check] ${driftMsg}`);
  console.log(
    `[check] ${summary.checked} checked · ${summary.passed} pass · ${failedText(failingRows(checked))} · ${summary.flaky} flaky · ${summary.skipped} skipped · ` +
      `a11y ${summary.a11yViolations} violations (${summary.a11yNew} new)${runtimeText(checked)} · ${(summary.totalMs / 1000).toFixed(1)} s total`
  );
  for (const r of failingRows(checked).slice(0, 20)) console.log(failedLine(r));
  // `enf` is null only under --update, which exited above.
  const runtimeOff = /** @type {NonNullable<typeof enf>} */ (enf).gates.runtime === 'off';
  for (const l of runtimeLines(checked, { off: runtimeOff })) console.log(l);
  for (const l of reactLines(react, checked, P)) console.log(l);
  const sarif = str('sarif');
  if (sarif) {
    const entries = new Map(manifest.stories.map((e) => [e.id, e]));
    const log = sarifLog(out, {
      entries,
      version: PXSIG_VERSION,
      masks: true,
      drift: summary.drift,
    });
    writeSarifLog(resolve(sarif), log);
    console.log(sarifWrote(log, sarif));
  }
  const reactSarifFile = str('react-sarif');
  if (reactSarifFile) console.log(reactSarif(reactSarifFile, react, out, manifest.stories));
  console.log(`[check] wrote ${rel(reports)}/${outName}.json, summary${sfx}.md, junit${sfx}.xml`);
  // Integrity: what the run did not cover (unregistered stories, missing images, never-checked…).
  if (outName === 'check' && !suite) {
    try {
      const ctx = resolveContext(P);
      const ledger = await reconcile(
        ctx,
        sbIndex ? { index: await loadStoryIndex(ctx, { live: sbIndex }) } : {}
      );
      writeLedger(ctx, ledger);
      console.log(
        `[check] ${oneLine(ledger)}${ledger.summary.status === 'attention' ? ` → pxsig doctor --project ${P.name}` : ''}`
      );
    } catch (e) {
      // reconcile and its reads throw an Error.
      console.error(`[check] integrity: not computed (${/** @type {Error} */ (e).message})`);
    }
  }
  lock.release();
  // `enf` is null only under --update, which exited above.
  appendReadiness(P, /** @type {NonNullable<typeof enf>} */ (enf), gated, {
    source: 'check',
    suite,
    counts: checkCounts(out),
  });
  const last = lastLine(
    /** @type {NonNullable<typeof enf>} */ (enf),
    gated,
    /** @type {NonNullable<typeof enf>} */ (enf).configured.length ? readinessTally(P) : null
  );
  if (last) console.log(`[pxsig] ${last}`);
  process.exit(gated.exit);
}
