/**
 * check/update.mjs — `--update`: writes baselines from this run's renders instead of checking (a
 * person at a terminal, a typed phrase, every old baseline snapshotted and logged), and the a11y
 * baseline unless `--kind environment`. `--kind environment` is a re-take for a new render
 * environment: compared first (no retries), it writes only the entries that pass from a different
 * environment (check/retakeable.mjs), names the ones it refuses and counts the ones it keeps, and
 * logs `passed: true`, so each keeps the review of a reviewed baseline it replaces
 * (lib/integrity/unreviewed.mjs). Otherwise, a baseline whose masks changed is written only under
 * `--allow-masks` (alone: every entry; with ids: those), and each one is named
 * either way. A render whose page had a runtime error (lib/capture/runtime.mjs) is never written,
 * unless the runtime gate is `off`: it is named, and the run exits 1. Always exits.
 */
import { notKept } from '../lib/decisions.mjs';
import { ask } from '../lib/term.mjs';
import { readA11yBaseline, writeJson } from '../lib/files.mjs';
import { maskChange } from '../lib/mask-words.mjs';
import { annotateRow, byId } from '../lib/env.mjs';
import { buildRow } from '../lib/rows.mjs';
import { retakeable } from './retakeable.mjs';
import { writeBaselines } from './write-baselines.mjs';
import { wrote } from './steps.mjs';
import { runtimeRefused } from '../lib/runtime.mjs';
import { resolveEnforcement } from '../lib/enforcement.mjs';
/** @import { CheckSetup, Die } from './setup.mjs' */
/** @import { Selection } from './select.mjs' */
/** @import { Prepared } from './prepare.mjs' */
/** @import { Rendered } from './render.mjs' */
/** @import { Compared } from './compare.mjs' */
/** @import { EnvRecord, ManifestEntry } from '../types.js' */
/** @import { A11yBaseline } from '../types/t5.js' */

/**
 * @param {CheckSetup} S
 * @param {Selection} sel
 * @param {Prepared} prep
 * @param {Rendered} run
 * @param {Compared} [cmp] this run compared, for `--kind environment`
 * @returns {Promise<never>}
 */
export async function update(S, sel, prep, run, cmp) {
  const { P, rust, runPath, pngDir, str, kind, flags } = S;
  const { entries } = sel;
  const { pool, fence, current } = prep;
  const { results, renderErrors, onlyFile } = run;
  /** @type {Die} */
  const die = S.die;
  const passed = kind === 'environment';
  // a11y.json, as pxsig writes it: read before anything is asked or written, so one that cannot be
  // read stops the update with every baseline as it was.
  /** @type {A11yBaseline | null} */
  let a11yBase = null;
  if (!passed)
    try {
      a11yBase = readA11yBaseline(P, {});
    } catch (e) {
      await pool.close();
      die(/** @type {Error} */ (e).message);
    }
  /** @type {{ id: string, why: string }[]} */
  let refused = [];
  // renderStories gives every result its entry's id.
  let ok = /** @type {string[]} */ (results.filter((r) => r.png).map((r) => r.id));
  if (passed) {
    // The run compared first (check.mjs): `cmp` is set for `--kind environment`.
    const { rows, rustRes } = /** @type {Compared} */ (cmp);
    /** @type {string[]} */
    let kept;
    ({
      take: ok,
      kept,
      refused,
    } = environmentOnly({
      entries,
      rows,
      render: run.render,
      envs: { ...rustRes.baselineEnvs, ...byId(current) },
      current,
      ignore: prep.envCfg.ignore,
      manifest: S.manifest,
    }));
    for (const r of refused) console.error(`  not re-taken: ${r.id}: ${r.why}`);
    if (kept.length)
      console.error(
        `  kept: ${kept.length} entr${kept.length === 1 ? 'y' : 'ies'} whose baseline's environment is the same or differs only in minor fields`
      );
    if (!ok.length) {
      await pool.close();
      die(
        '--kind environment: no entry passes with a baseline from a different environment; nothing written',
        renderErrors ? 2 : refused.length ? 1 : 0
      );
    }
  }
  // A render whose page had a runtime error is no baseline, unless the runtime gate is off for this
  // run (config, PXSIG_ENFORCEMENT, --warn/--enforce, as a check resolves it). An enforcement block
  // that does not resolve leaves the gate at its default, enforce.
  /** @type {string} */
  let runtimeGate = 'enforce';
  try {
    runtimeGate = resolveEnforcement(P, { flags }).gates.runtime;
  } catch {
    // keep enforce
  }
  const noBaseline = runtimeRefused(
    results.filter((r) => r.id && ok.includes(r.id)),
    runtimeGate
  );
  for (const r of noBaseline) console.error(`  not written: ${r.id}: ${r.why}`);
  if (noBaseline.length) {
    refused = [...refused, ...noBaseline];
    ok = ok.filter((id) => !noBaseline.some((r) => r.id === id));
    if (!ok.length) {
      await pool.close();
      die(
        '--update: every render to write had a runtime error (enforcement.gates.runtime); nothing written',
        renderErrors ? 2 : 1
      );
    }
  }
  // Writing baselines unseen is the riskiest thing pxsig does: a person at a terminal only, a typed
  // phrase, and every old baseline snapshotted + logged (lib/approvals.mjs) so `approve undo` works.
  // For reviewed changes prefer `cli.mjs approve plan` / `apply`, which also checks colour vs shape.
  const phrase = `UPDATE ${ok.length} BASELINES`;
  if (
    (await ask(
      passed
        ? `--update --kind environment replaces ${ok.length} baselines with this run's renders (they pass; only the environment differs). Type "${phrase}" to continue: `
        : `--update replaces ${ok.length} baselines with renders nobody reviewed. Type "${phrase}" to continue: `
    )) !== phrase
  ) {
    await pool.close();
    die('not confirmed: nothing was written', 1);
  }
  fence();
  const step = S.steps.step('Writing baselines');
  // The write itself, shared with the pxsig repository's own screens (check/write-baselines.mjs).
  const reason = str('reason');
  /** @type {Awaited<ReturnType<typeof writeBaselines>>} */
  let written;
  try {
    written = await writeBaselines({
      P,
      engine: async (a) => (await rust(a, { partial: true })).out,
      runPath,
      pngDir,
      onlyFile,
      entries,
      ids: ok,
      current,
      via: 'check-update',
      kind,
      passed,
      // `--reason` stays local (lib/decisions.mjs); `via: "check-update"` says the rest.
      reason,
      allowMasks: allowMasks(flags['allow-masks']),
    });
    if (a11yBase) {
      // Only the baselines written: a refused or failed one keeps its line.
      const took = new Set(written.written);
      for (const r of results)
        if (r.id && took.has(r.id) && r.a11y?.violations)
          a11yBase[r.id] = r.a11y.violations.map((v) => v.id).sort();
      writeJson(P.store.a11y, a11yBase, { pretty: true });
    }
  } finally {
    await pool.close();
  }
  const { res, ignored, state } = written;
  step.done(...wrote(res.summary));
  console.log(
    `[check] baselines: ${res.summary.stories - res.summary.failed} written in ${res.summary.elapsedMs.toFixed(0)} ms (Rust) · ${res.summary.failed} failed · render errors ${renderErrors}`
  );
  for (const e of res.errors) console.error(`  ${e}`);
  // A masks change is never written unnamed (crates/pxsig-cli/src/batch/masks.rs).
  for (const m of res.masksChanged ?? [])
    if (m.written) console.error(`  ${m.id}: ${maskChange(m)} (written under --allow-masks)`);
  if (reason && ok.length && !ignored) console.error(notKept(P, 'Reason', state));
  process.exit(res.summary.failed || renderErrors ? 2 : refused.length ? 1 : 0);
}

/**
 * The entries a re-take for a new environment writes, keeps and refuses (check/retakeable.mjs),
 * from this run's verdicts with each render's environment against its baseline's.
 * @param {object} o
 * @param {ManifestEntry[]} o.entries the selection
 * @param {Compared['rows']} o.rows the engine's verdicts, by id
 * @param {Rendered['render']} o.render the renders, by id
 * @param {Record<string, EnvRecord>} o.envs every environment a verdict names, by id
 * @param {Record<string, EnvRecord>} o.current this run's environment, by browser
 * @param {string[]} [o.ignore] the environment fields config ignores
 * @param {{ defaultMode?: string }} o.manifest
 */
export function environmentOnly({ entries, rows, render, envs, current, ignore, manifest }) {
  return retakeable(
    entries.map((e) =>
      annotateRow(buildRow(e, rows.get(e.id), render.get(e.id), null, manifest, null), {
        current,
        envs,
        ignore,
      })
    )
  );
}

/**
 * The engine's `--allow-masks` for the flag as given: alone, every entry; with ids, those.
 * @param {string | boolean | undefined} v
 */
const allowMasks = (v) =>
  v === true ? ['--allow-masks'] : typeof v === 'string' ? [`--allow-masks=${v}`] : [];
