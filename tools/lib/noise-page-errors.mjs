/**
 * noise-page-errors.mjs — page exceptions on the dashboard's fixture screens, run to run.
 * Of the runtime gate's signals, `pxsig dashboard check` records per screen only the page's
 * uncaught exceptions (each report.json screen's `errors`); one makes that screen fail. It records
 * no console errors, React warnings or long tasks, so this is not the runtime gate the example's
 * stories are measured on (lib/noise-runtime.mjs). `render` keeps each screen's id and page errors
 * (`pageErrorRecord`); `compare` sets two runs of the same screens side by side
 * (`pageErrorScenario`, by the rule in lib/noise-shared.mjs `changedErrors`) and counts every
 * message over every run (`pageErrorTotals`). Screens with the same page errors in both runs are
 * counted apart (`consistent`), for a person to judge. Pure functions on the screens; no file is
 * read here.
 */
import { messageOf } from '../../packages/pxsig/src/lib/runtime-message.mjs';
import { PAGE_ERROR, shotName } from '../../packages/pxsig/src/dashboard-check/compare.mjs';
import { tally } from './noise-runtime.mjs';
import {
  cell,
  changedErrors,
  fpDetails,
  listed,
  messageTable,
  perPlatform,
  rateOf,
} from './noise-shared.mjs';
/** @import { ScreenResult } from '../../packages/pxsig/src/types/t4.js' */
/** @import { PageErrorRecord } from './noise-shared.mjs' */

/**
 * What `render` keeps of a dashboard check's report.json: each screen's id (its screenshot's name,
 * as the pixel tables name it) and its page errors, each cleaned as the runtime gate cleans a
 * message (lib/runtime-message.mjs `messageOf`: no local host, port or folder), so the same error
 * reads the same in every run. A screen that did not render for a reason other than a page error
 * (a landmark missing, a Playwright error: dashboard-check/capture.mjs) stopped before it was
 * checked in full, so its errors may be only the first: it is `unread`. A page error's reason
 * starts with `PAGE_ERROR` (dashboard-check/compare.mjs).
 * @param {{ screens?: (Pick<ScreenResult, 'feature' | 'index' | 'theme'> &
 *   Partial<Pick<ScreenResult, 'errors' | 'rendered' | 'reason'>>)[] }} report
 * @returns {PageErrorRecord}
 */
export function pageErrorRecord(report) {
  return {
    screens: (report.screens ?? []).map((s) => ({
      id: shotName(s),
      errors: (s.errors ?? []).map((e) => messageOf([e])),
      ...(s.rendered === false && !s.reason?.startsWith(PAGE_ERROR)
        ? { unread: /** @type {const} */ (true) }
        : {}),
    })),
  };
}

/**
 * One scenario: the screens both runs checked. `fp` when `changedErrors` is not empty;
 * `consistent` the same errors in both, both checked in full; `unread` a screen not checked in full
 * in one run or both, which is otherwise neither; a screen with none in either is neither.
 * `compared` leaves out the screens checked in full in neither run. Each list names the first
 * error only one run had, else B's first.
 * @param {PageErrorRecord} A
 * @param {PageErrorRecord} B
 */
export function pageErrorScenario(A, B) {
  const ra = new Map(A.screens.map((s) => [s.id, s]));
  const both = B.screens.flatMap((b) => {
    const a = ra.get(b.id);
    return a ? [{ id: b.id, a, b, changed: changedErrors(a, b) }] : [];
  });
  const fp = both.filter((s) => s.changed?.length);
  const read = both.filter((s) => !s.a.unread && !s.b.unread);
  return {
    screens: both.length,
    compared: both.filter((s) => s.changed).length,
    fp: listed(fp),
    // Both read in full and none changed: the same messages in both, so A's say whether any.
    consistent: listed(read.filter((s) => !s.changed?.length && s.a.errors.length)),
    unread: both.length - read.length,
    // Each run's screens with a page error, of the screens both runs have (unread ones too).
    a: both.filter((s) => s.a.errors.length).length,
    b: both.filter((s) => s.b.errors.length).length,
  };
}
/** @typedef {ReturnType<typeof pageErrorScenario>} PageErrorScenario */

/**
 * Every run's screens with a page error, and every message over the runs: in how many runs, per
 * platform, on how many screens, and flaky when some of one platform's runs had it and not all
 * (the runtime tool's tally, lib/noise-runtime.mjs `tally`, each page error an `exception`). The
 * rate is over the scenarios: their `fp` screens of the screens they compared.
 * @param {{ platform: string, run: string, record: PageErrorRecord }[]} runs
 * @param {{ pageErrors: PageErrorScenario | null }[]} scenarios
 */
export function pageErrorTotals(runs, scenarios) {
  const t = tally(
    runs.map((r) => ({
      suite: 'dashboard',
      platform: r.platform,
      run: r.run,
      record: {
        summary: { runtimeErrors: 0, runtimeWarnings: 0, runtimeGate: null },
        rows: r.record.screens.map((s) => ({
          id: s.id,
          runtime: {
            errors: s.errors.map((message) => ({
              source: /** @type {const} */ ('exception'),
              message,
            })),
            warnings: [],
          },
        })),
      },
    }))
  );
  return {
    rate: rateOf(
      scenarios.map((s) => s.pageErrors),
      (x) => ({ fp: x.fp.count, compared: x.compared })
    ),
    runs: t.runs.map((x) => ({
      platform: x.platform,
      run: x.run,
      screens: x.entries,
      withErrors: x.errors,
    })),
    messages: t.messages.map(({ suite: _s, kind: _k, source: _src, stories, ...m }) => ({
      ...m,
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
  return [
    head,
    '',
    scope,
    '',
    `**${r.fp} of ${r.compared}** screens compared (${r.pct.toFixed(2)}%, over ${r.scenarios} scenarios) have a page exception in one run that the other did not have: a false positive of the run that has it. A screen not checked in full (it failed for a reason other than a page exception) counts for what it said, not for what it did not; a screen checked in full in neither run is not compared. Consistent: the same exceptions in both runs, both checked in full, for a person to judge. Unread: screens not checked in full in one run or both; neither, unless a false positive.`,
    '',
    '| Scenario | A → B | Screens | FP page exceptions | Consistent | Unread | With exceptions in A | in B |',
    '|---|---|---:|---:|---:|---:|---:|---:|',
    ...scenarios.flatMap((s) => {
      const x = s.pageErrors;
      return x
        ? [
            `| ${s.kind} | ${s.a} → ${s.b} | ${x.screens} | ${x.fp.count} | ${x.consistent.count} | ${x.unread} | ${x.a} | ${x.b} |`,
          ]
        : [];
    }),
    '',
    '| Run | Screens | With page exceptions |',
    '|---|---:|---:|',
    ...t.runs.map((x) => `| ${x.run} | ${x.screens} | ${x.withErrors} |`),
    '',
    ...messageTable(
      'Every page exception: in how many runs, per platform, and on how many screens; flaky when a platform has it in some of its runs, not all.',
      ['| Message | Runs | Per platform | Screens | Flaky |', '|---|---:|---|---:|---|'],
      t.messages,
      (m) =>
        `| ${cell(m.message)} | ${m.runs} of ${m.of} | ${perPlatform(m)} | ${m.screens} | ${m.flaky ? 'yes' : ''} |`
    ),
    ...fpDetails(
      'Page-exception false positives',
      scenarios.flatMap((s) =>
        (s.pageErrors?.fp.ids ?? []).map((x) => `- ${s.a} → ${s.b}: ${cell(x)}`)
      )
    ),
  ];
}
