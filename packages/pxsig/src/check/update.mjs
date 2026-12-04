/**
 * check/update.mjs — `--update`: writes baselines from this run's renders instead of checking (a
 * person at a terminal, a typed phrase, every old baseline snapshotted and logged), and the a11y
 * baseline unless `--kind environment`. `--kind environment` is a re-take for a new render
 * environment: compared first, it writes only the entries that pass from another environment
 * (check/retakeable.mjs), names every other one, and logs `passed: true`, so each keeps its
 * reviewed baseline's review (lib/integrity/unreviewed.mjs). A baseline whose masks changed is
 * written only under `--allow-masks` (alone: every entry; with ids: those), and each one is named
 * either way. Always exits.
 */
import { existsSync, readFileSync } from 'node:fs';
import { notKept } from '../lib/decisions.mjs';
import { ask } from '../lib/term.mjs';
import { writeJson } from '../lib/files.mjs';
import { maskChange } from '../lib/mask-words.mjs';
import { annotateRow, byId } from '../lib/env.mjs';
import { buildRow } from '../lib/rows.mjs';
import { retakeable } from './retakeable.mjs';
import { writeBaselines } from './write-baselines.mjs';
import { wrote } from './steps.mjs';
/** @import { CheckSetup, Die } from './setup.mjs' */
/** @import { Selection } from './select.mjs' */
/** @import { Prepared } from './prepare.mjs' */
/** @import { Rendered } from './render.mjs' */
/** @import { Compared } from './compare.mjs' */
/** @import { ManifestEntry } from '../types.js' */
/** @import { A11yBaseline } from '../types/t4.js' */

/**
 * @param {CheckSetup} S
 * @param {Selection} sel
 * @param {Prepared} prep
 * @param {Rendered} run
 * @param {Compared} [cmp] this run compared, for `--kind environment`
 * @returns {Promise<never>}
 */
export async function update(S, sel, prep, run, cmp) {
  const { P, rust, runPath, pngDir, str, kind, a11yBaselinePath, flags } = S;
  const { entries } = sel;
  const { pool, fence, current } = prep;
  const { results, renderErrors, onlyFile } = run;
  /** @type {Die} */
  const die = S.die;
  const passed = kind === 'environment';
  /** @type {{ id: string, why: string }[]} */
  let refused = [];
  // renderStories gives every result its entry's id.
  let ok = /** @type {string[]} */ (results.filter((r) => r.png).map((r) => r.id));
  if (passed) {
    ({ take: ok, refused } = environmentOnly(S, sel, prep, run, /** @type {Compared} */ (cmp)));
    for (const r of refused) console.error(`  not re-taken: ${r.id}: ${r.why}`);
    if (!ok.length) {
      await pool.close();
      die(
        '--kind environment: no entry passes with a baseline from another environment; nothing written',
        refused.length ? 1 : 0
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
  const { res, ignored } = writeBaselines({
    P,
    engine: (a) => rust(a, { partial: true }).out,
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
  if (kind !== 'environment') {
    // a11y.json, as pxsig writes it.
    const a11yBase = existsSync(a11yBaselinePath)
      ? /** @type {A11yBaseline} */ (JSON.parse(readFileSync(a11yBaselinePath, 'utf8')))
      : {};
    for (const r of results)
      if (r.a11y?.violations)
        // renderStories gives every result its entry's id.
        a11yBase[/** @type {string} */ (r.id)] = r.a11y.violations.map((v) => v.id).sort();
    writeJson(a11yBaselinePath, a11yBase, { pretty: true });
  }
  await pool.close();
  step.done(...wrote(res.summary));
  console.log(
    `[check] baselines: ${res.summary.stories - res.summary.failed} written in ${res.summary.elapsedMs.toFixed(0)} ms (Rust) · ${res.summary.failed} failed · render errors ${renderErrors}`
  );
  for (const e of res.errors) console.error(`  ${e}`);
  // A masks change is never written unnamed (crates/pxsig-cli/src/batch/masks.rs).
  for (const m of res.masksChanged ?? [])
    if (m.written) console.error(`  ${m.id}: ${maskChange(m)} (written under --allow-masks)`);
  if (reason && ok.length && !ignored) console.error(notKept(P));
  process.exit(res.summary.failed || renderErrors ? 2 : refused.length ? 1 : 0);
}

/**
 * The entries a re-take for a new environment writes, and the ones it refuses (check/retakeable.mjs),
 * from this run's verdicts with each render's environment against its baseline's.
 * @param {CheckSetup} S
 * @param {Selection} sel
 * @param {Prepared} prep
 * @param {Rendered} run
 * @param {Compared} cmp
 */
function environmentOnly(S, sel, prep, run, cmp) {
  const { current, envCfg } = prep;
  const envs = { ...cmp.rustRes.baselineEnvs, ...byId(current) };
  return retakeable(
    sel.entries.map((e) =>
      annotateRow(buildRow(e, cmp.rows.get(e.id), run.render.get(e.id), null, S.manifest, null), {
        current,
        envs,
        ignore: envCfg.ignore,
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
