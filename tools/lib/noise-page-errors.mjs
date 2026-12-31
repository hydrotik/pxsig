/**
 * noise-page-errors.mjs — page exceptions on the dashboard's fixture screens, run to run.
 * Of the runtime gate's signals, `pxsig dashboard check` records per screen only the page's
 * uncaught exceptions (each report.json screen's `errors`); one makes that screen fail. It records
 * no console errors, React warnings or long tasks, so this is not the runtime gate the example's
 * stories are measured on (lib/noise-runtime.mjs). `render` keeps each screen's id and page errors
 * (`pageErrorRecord`); `compare` sets two runs of the same screens side by side
 * (`pageErrorScenario`) and counts every message over every run (`pageErrorTotals`). Each run's
 * check stands on its own, so a page error one run has and the other does not is a false positive
 * of whichever run has it: it comes and goes. Screens with the same page errors in both runs are
 * counted apart (`consistent`), for a person to judge. Pure functions on the screens; no file is
 * read here but by `readPageErrors`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { cell, runtimeTotals } from './noise-runtime.mjs';
/** @import { RuntimeRecord } from './noise-runtime.mjs' */

/**
 * @typedef {{ id: string, errors: string[] }} ScreenErrors
 * @typedef {{ screens: ScreenErrors[] }} PageErrorRecord
 */

/** How many screen ids a list keeps in the report. */
const LIST = 8;

/**
 * A screen's id, the same in every run: its screenshot's name without `.png` (feature, place in
 * the feature from 1, theme), plus `__<w>px` when the screen sets its own viewport width.
 * @param {{ feature: string, index: number, theme: string, width?: number }} s
 */
export const screenId = (s) =>
  `${s.feature}__${s.index + 1}__${s.theme}${s.width ? `__${s.width}px` : ''}`;

/**
 * What `render` keeps of a dashboard check's report.json: each screen's id and its page errors.
 * @param {{ screens?: { feature: string, index: number, theme: string, width?: number,
 *   errors?: string[] }[] }} report
 * @returns {PageErrorRecord}
 */
export function pageErrorRecord(report) {
  return {
    screens: (report.screens ?? []).map((s) => ({ id: screenId(s), errors: s.errors ?? [] })),
  };
}

/** A run's record file, beside its renders: `dashboard/run1.page-errors.json`. */
export const pageErrorFile = (/** @type {string} */ runDir) => `${runDir}.page-errors.json`;

/**
 * A run's record, or null when it has none (renders by an earlier gate-noise).
 * @param {string} runDir
 * @returns {PageErrorRecord | null}
 */
export function readPageErrors(runDir) {
  const f = pageErrorFile(runDir);
  return existsSync(f)
    ? /** @type {PageErrorRecord} */ (JSON.parse(readFileSync(f, 'utf8')))
    : null;
}

/**
 * The record as the runtime tool's rows, each page error an `exception` (what `pxsig check` calls
 * an uncaught one), so the messages are tallied as the runtime gate's are.
 * @param {PageErrorRecord} r
 * @returns {RuntimeRecord}
 */
const asRuntime = (r) => ({
  summary: { runtimeErrors: 0, runtimeWarnings: 0, runtimeGate: null },
  rows: r.screens.map((s) => ({
    id: s.id,
    runtime: {
      errors: s.errors.map((message) => ({ source: /** @type {const} */ ('exception'), message })),
      warnings: [],
    },
  })),
});

/** @param {string[]} xs */
const set = (xs) => [...new Set(xs)].sort();

/**
 * One scenario: the screens both runs checked. `fp` a screen whose page errors differ between the
 * runs (one has an error the other does not); `consistent` the same errors in both; a screen with
 * none in either is neither. Each list names the first error only one run had, else the first.
 * @param {PageErrorRecord} A
 * @param {PageErrorRecord} B
 */
export function pageErrorScenario(A, B) {
  const ra = new Map(A.screens.map((s) => [s.id, set(s.errors)]));
  const both = B.screens.filter((s) => ra.has(s.id));
  /** @type {{ id: string, first: string }[]} */
  const fp = [];
  /** @type {{ id: string, first: string }[]} */
  const consistent = [];
  for (const s of both) {
    const a = /** @type {string[]} */ (ra.get(s.id));
    const b = set(s.errors);
    if (!a.length && !b.length) continue;
    const odd = [...b.filter((m) => !a.includes(m)), ...a.filter((m) => !b.includes(m))];
    (odd.length ? fp : consistent).push({ id: s.id, first: odd[0] ?? b[0] });
  }
  const pick = (/** @type {{ id: string, first: string }[]} */ xs) => ({
    count: xs.length,
    ids: xs.slice(0, LIST).map((x) => `${x.id}: ${x.first}`),
  });
  return {
    screens: both.length,
    fp: pick(fp),
    consistent: pick(consistent),
    // Each run's screens with a page error, of those compared.
    a: both.filter((s) => ra.get(s.id)?.length).length,
    b: both.filter((s) => s.errors.length).length,
  };
}
/** @typedef {ReturnType<typeof pageErrorScenario>} PageErrorScenario */

/**
 * Every run's screens with a page error, and every message over the runs: in how many runs, per
 * platform, on how many screens, and flaky when some of one platform's runs had it and not all
 * (the runtime tool's tally, lib/noise-runtime.mjs `runtimeTotals`). The rate is over the
 * scenarios: their `fp` screens of the screens they compared.
 * @param {{ platform: string, run: string, record: PageErrorRecord }[]} runs
 * @param {{ pageErrors: PageErrorScenario | null }[]} scenarios
 */
export function pageErrorTotals(runs, scenarios) {
  const t = runtimeTotals(
    runs.map((r) => ({
      suite: 'dashboard',
      platform: r.platform,
      run: r.run,
      record: asRuntime(r.record),
    })),
    []
  );
  const measured = scenarios.flatMap((s) => (s.pageErrors ? [s.pageErrors] : []));
  const fp = measured.reduce((n, s) => n + s.fp.count, 0);
  const compared = measured.reduce((n, s) => n + s.screens, 0);
  return {
    rate: { fp, compared, scenarios: measured.length, pct: compared ? (100 * fp) / compared : 0 },
    runs: t.runs.map((x) => ({
      platform: x.platform,
      run: x.run,
      screens: x.entries,
      withErrors: x.errors,
    })),
    messages: t.messages.map(({ suite: _suite, kind: _kind, stories, ...m }) => ({
      ...m,
      message: m.message.replace(/^exception: /, ''),
      screens: stories,
    })),
  };
}
/** @typedef {ReturnType<typeof pageErrorTotals>} PageErrorTotals */

/**
 * The report's page-exception tables, for its Markdown.
 * @param {PageErrorTotals | null} t
 * @param {{ kind: string, a: string, b: string, pageErrors: PageErrorScenario | null }[]} scenarios
 * @returns {string[]}
 */
export function pageErrorMarkdown(t, scenarios) {
  const head = "### Page exceptions on the dashboard's screens, run to run";
  const scope =
    "Of the runtime gate's signals, `pxsig dashboard check` records only a screen's uncaught page exceptions (one fails the screen): not its console errors, React warnings or long tasks.";
  if (!t?.runs.length)
    return [
      head,
      '',
      scope,
      '',
      'Not recorded: no dashboard run has a page-error record (renders by an earlier gate-noise).',
      '',
    ];
  const r = t.rate;
  const lines = [
    head,
    '',
    scope,
    '',
    `**${r.fp} of ${r.compared}** screens compared (${r.pct.toFixed(2)}%, over ${r.scenarios} scenarios) have a page exception in one run that the other did not have: a false positive of the run that has it. Consistent: the same exceptions in both runs, for a person to judge.`,
    '',
    '| Scenario | A → B | Screens | FP page exceptions | Consistent | With exceptions in A | in B |',
    '|---|---|---:|---:|---:|---:|---:|',
    ...scenarios.flatMap((s) => {
      const x = s.pageErrors;
      return x
        ? [
            `| ${s.kind} | ${s.a} → ${s.b} | ${x.screens} | ${x.fp.count} | ${x.consistent.count} | ${x.a} | ${x.b} |`,
          ]
        : [];
    }),
    '',
    '| Run | Screens | With page exceptions |',
    '|---|---:|---:|',
    ...t.runs.map((x) => `| ${x.run} | ${x.screens} | ${x.withErrors} |`),
    '',
  ];
  if (t.messages.length)
    lines.push(
      'Every page exception: in how many runs, per platform, and on how many screens; flaky when a platform has it in some of its runs, not all.',
      '',
      '| Message | Runs | Per platform | Screens | Flaky |',
      '|---|---:|---|---:|---|',
      ...t.messages
        .slice(0, 40)
        .map(
          (m) =>
            `| ${cell(m.message)} | ${m.runs} of ${m.of} | ${m.platforms.map((p) => `${p.platform} ${p.runs} of ${p.of}`).join(' · ')} | ${m.screens} | ${m.flaky ? 'yes' : ''} |`
        ),
      ...(t.messages.length > 40 ? ['', `… ${t.messages.length - 40} more in the JSON.`] : []),
      ''
    );
  const fps = scenarios.flatMap((s) =>
    (s.pageErrors?.fp.ids ?? []).map((x) => `- ${s.a} → ${s.b}: ${cell(x)}`)
  );
  if (fps.length)
    lines.push(
      '<details><summary>Page-exception false positives</summary>',
      '',
      ...fps,
      '',
      '</details>',
      ''
    );
  return lines;
}
