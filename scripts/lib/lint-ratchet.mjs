/**
 * lint-ratchet.mjs — lint warnings may only go down.
 *
 * oxlint warnings do not fail `pnpm lint:ci`, so on their own they only grow.
 * This counts them per file and rule and compares the counts with a recorded
 * baseline, the same way the design-rules baseline works: a file may not gain
 * a warning of any rule, and once it loses one the baseline is lowered so it
 * stays lower.
 *
 * Zero dependencies; the caller runs oxlint and passes its JSON diagnostics.
 */
/** @import { Counts } from '../types.js' */

/**
 * `{ file: { rule: count } }` for the warnings in oxlint's JSON diagnostics.
 * @param {{ filename: string, code: string, severity: string }[]} diagnostics
 */
export function countWarnings(diagnostics) {
  /** @type {Counts} */
  const counts = {};
  for (const d of diagnostics) {
    if (d.severity !== 'warning') continue;
    const file = d.filename.replace(/\\/g, '/');
    counts[file] ??= {};
    counts[file][d.code] = (counts[file][d.code] ?? 0) + 1;
  }
  return sortKeys(counts);
}

/**
 * Every file/rule whose count rose above the baseline.
 * @param {Counts} baseline
 * @param {Counts} current
 */
export function regressions(baseline, current) {
  /** @type {{ file: string, rule: string, allowed: number, count: number }[]} */
  const out = [];
  for (const [file, rules] of Object.entries(current)) {
    for (const [rule, count] of Object.entries(rules)) {
      const allowed = baseline[file]?.[rule] ?? 0;
      if (count > allowed) out.push({ file, rule, allowed, count });
    }
  }
  return out;
}

/**
 * The baseline lowered to what is left: counts that fell drop, fixed entries
 * go, and nothing rises (new warnings are regressions, not baseline).
 * @param {Counts} baseline
 * @param {Counts} current
 */
export function lowered(baseline, current) {
  /** @type {Counts} */
  const next = {};
  for (const [file, rules] of Object.entries(baseline)) {
    for (const [rule, allowed] of Object.entries(rules)) {
      const now = Math.min(allowed, current[file]?.[rule] ?? 0);
      if (now > 0) (next[file] ??= {})[rule] = now;
    }
  }
  return sortKeys(next);
}

/**
 * One run of the ratchet: the baseline to write, if any, the lines to print and the exit code
 * (0 no file got worse, 1 one did, 2 the baseline is missing). A missing baseline is recorded only
 * with `init`, so deleting the file cannot pass the check.
 * @param {{ baseline: Counts | null, current: Counts, init: boolean, update: boolean }} run
 * @returns {{ exit: number, write: Counts | null, out: string[], err: string[] }}
 */
export function ratchet({ baseline, current, init, update }) {
  const tag = '[lint-warnings]';
  if (init)
    return {
      exit: 0,
      write: current,
      out: [`${tag} baseline recorded: ${total(current)} warnings`],
      err: [],
    };
  if (!baseline)
    return {
      exit: 2,
      write: null,
      out: [],
      err: [
        `${tag} scripts/lint-warnings-baseline.json is missing. Restore it, or record one with ` +
          '`node scripts/check-lint-warnings.mjs --init`.',
      ],
    };
  const worse = regressions(baseline, current);
  if (worse.length)
    return {
      exit: 1,
      write: null,
      out: [],
      err: [
        ...worse.map((r) => `${tag} ✗ ${r.file}: ${r.rule} ${r.allowed} → ${r.count}`),
        `${tag} ${worse.length} file/rule pair(s) got worse. Fix the new warnings ` +
          '(`pnpm lint` shows them), or suppress one inline with a reason.',
      ],
    };
  const next = lowered(baseline, current);
  if (update)
    return {
      exit: 0,
      write: next,
      out: [`${tag} baseline lowered: ${total(baseline)} → ${total(next)}`],
      err: [],
    };
  const drop = total(baseline) - total(current);
  return {
    exit: 0,
    write: null,
    out: [
      `${tag} ok — ${total(current)} warnings (baseline ${total(baseline)})` +
        (drop > 0 ? `; run with --update to lock in the ${drop} fixed` : ''),
    ],
    err: [],
  };
}

/**
 * Total warnings in a `{ file: { rule: count } }` map.
 * @param {Counts} counts
 */
export function total(counts) {
  return Object.values(counts).reduce(
    (sum, rules) => sum + Object.values(rules).reduce((a, b) => a + b, 0),
    0
  );
}

/**
 * @param {Counts} counts
 * @returns {Counts}
 */
function sortKeys(counts) {
  return Object.fromEntries(
    Object.keys(counts)
      .sort()
      .map((file) => [
        file,
        Object.fromEntries(
          Object.keys(counts[file])
            .sort()
            .map((rule) => [rule, counts[file][rule]])
        ),
      ])
  );
}
