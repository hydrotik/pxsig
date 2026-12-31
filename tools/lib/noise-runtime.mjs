/**
 * noise-runtime.mjs — the runtime gate's false positives on renders of the same stories, beside
 * the pixel gate's (lib/noise-compare.mjs). `render` keeps, per run, what its check wrote about
 * each story's page (check.json's rows' `runtime` and its summary's runtime counts,
 * `runtimeRecord`); `compare` sets two runs side by side (`runtimeScenario`) and counts every
 * message over every run (`runtimeTotals`). The stories are the same in every run, so an error
 * message one run's page said and the other's did not is a false positive of the run that said it,
 * in either direction (`changedErrors`, the rule lib/noise-page-errors.mjs uses too): it comes and
 * goes. The same errors in both runs are counted apart (`consistent`): the story's own, or a message
 * the gate reads the same way every time, for a person to judge. Warnings, long tasks and pages not
 * read are alerts: counted, never a failure. Pure functions on the rows; no file is read here but
 * by `readRecord`.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { runtimeCounts } from '../../packages/pxsig/src/lib/runtime.mjs';
/** @import { RuntimeSignals } from '../../packages/pxsig/src/types.js' */
/** @import { PageErrorRecord } from './noise-page-errors.mjs' */

/**
 * @typedef {{ id: string, runtime?: RuntimeSignals }} RuntimeRow
 * @typedef {{
 *   summary: { runtimeErrors: number, runtimeWarnings: number, runtimeGate: string | null },
 *   rows: RuntimeRow[]
 * }} RuntimeRecord
 * @typedef {{ errors: string[], errorCount: number, warnings: string[], warningCount: number,
 *   longTasks: number, longestMs: number, unread: boolean }} Signals
 * @typedef {'fp' | 'consistent' | 'alerts'} Verdict
 * @typedef {{ runtime: RuntimeRecord, 'page-errors': PageErrorRecord }} Records
 */

/** How many ids a list keeps in the report. */
const LIST = 8;

/**
 * What `render` keeps of a check.json: each checked row's id and `runtime`, and the summary's
 * runtime counts (0 and null when no row had `runtime`, as check.json then leaves them out). A
 * skipped row is left out: its `runtime` is an earlier check's, so the gate counts nothing of it
 * (lib/runtime.mjs `rowRuntimeCounts`).
 * @param {{ rows?: (RuntimeRow & { skipped?: boolean })[],
 *   summary?: { runtimeErrors?: number, runtimeWarnings?: number, runtimeGate?: string } }} check
 * @returns {RuntimeRecord}
 */
export function runtimeRecord(check) {
  const s = check.summary ?? {};
  return {
    summary: {
      runtimeErrors: s.runtimeErrors ?? 0,
      runtimeWarnings: s.runtimeWarnings ?? 0,
      runtimeGate: s.runtimeGate ?? null,
    },
    rows: (check.rows ?? [])
      .filter((r) => !r.skipped)
      .map((r) => (r.runtime ? { id: r.id, runtime: r.runtime } : { id: r.id })),
  };
}

/**
 * Before each run, what `render` reads after it goes: the renders, the check's check.json and its
 * run manifest. A check that stops before writing them then fails the reads that follow, rather
 * than leaving the run before's to be kept as this run's. The rest of the store stays, as it did.
 * @param {string} store
 */
export function clearRun(store) {
  for (const f of ['renders', 'reports/check.json', 'reports/.run/manifest.json'])
    rmSync(join(store, f), { recursive: true, force: true });
}

/**
 * A run's record file of one kind, beside its renders: `example/run1.runtime.json`,
 * `dashboard/run1.page-errors.json`.
 * @param {string} runDir
 * @param {keyof Records} kind
 */
export const recordFile = (runDir, kind) => `${runDir}.${kind}.json`;

/**
 * A run's record of one kind, or null when it has none (a render by an earlier gate-noise, or a
 * suite whose check records none).
 * @template {keyof Records} K
 * @param {string} runDir
 * @param {K} kind
 * @returns {Records[K] | null}
 */
export function readRecord(runDir, kind) {
  const f = recordFile(runDir, kind);
  return existsSync(f) ? /** @type {Records[K]} */ (JSON.parse(readFileSync(f, 'utf8'))) : null;
}

const text = (/** @type {{ source: string, message: string }} */ m) => `${m.source}: ${m.message}`;

/**
 * One row's signals, its messages as `source: message`, sorted. `errorCount` is the gate's own
 * count (lib/runtime.mjs `runtimeCounts`); warnings, long tasks and a page not read are kept
 * apart, where the gate counts each as a warning.
 * @param {RuntimeSignals | undefined} rt
 * @returns {Signals}
 */
export function signals(rt) {
  return {
    errors: (rt?.errors ?? []).map(text).sort(),
    errorCount: runtimeCounts(rt).errors,
    warnings: (rt?.warnings ?? []).map(text).sort(),
    warningCount: (rt?.warnings.length ?? 0) + (rt?.more?.warnings ?? 0),
    longTasks: rt?.longTasks?.count ?? 0,
    longestMs: rt?.longTasks?.longestMs ?? 0,
    unread: rt?.unread === true,
  };
}

/** @param {Signals} s */
const quiet = (s) => !s.errorCount && !s.warningCount && !s.longTasks && !s.unread;
/**
 * The error messages one run said and the other did not, by text, in either direction: B's that
 * A lacks, then A's that B lacks. The false-positive rule of both the runtime and the
 * page-exception tables. Only the messages listed are compared: the count of those past the
 * first 10 (`more`) is no evidence of a new one.
 * @param {readonly string[]} a
 * @param {readonly string[]} b
 */
export const changedErrors = (a, b) => {
  const inA = new Set(a);
  const inB = new Set(b);
  return [...new Set([...b.filter((m) => !inA.has(m)), ...a.filter((m) => !inB.has(m))])];
};

/**
 * The runtime verdict on two runs' rows of the same story: `fp` one run's page said an error the
 * other's did not (`changedErrors`); `consistent` both said errors, the same ones; `alerts` no
 * error in either, a warning, long task or page not read in one; null nothing in either.
 * @param {Signals} a
 * @param {Signals} b
 * @returns {Verdict | null}
 */
export function verdict(a, b) {
  if (a.errorCount || b.errorCount)
    return changedErrors(a.errors, b.errors).length ? 'fp' : 'consistent';
  return quiet(a) && quiet(b) ? null : 'alerts';
}

/** @param {Signals[]} xs @param {(s: Signals) => boolean} f */
const count = (xs, f) => xs.filter(f).length;

/**
 * One scenario's runtime: B's rows against A's for the stories both rendered. A false positive is a
 * story with an error in one run and not the other (`fp`, above) whose pixels pass the whole gate
 * (`pixelPass`): one that fails on its pixels too is the pixel gate's already. Lists every story
 * with a signal in either run, each run's signals beside its verdict.
 * @param {RuntimeRecord} A
 * @param {RuntimeRecord} B
 * @param {string[]} ids the stories the scenario compares
 * @param {Set<string>} pixelPass the stories whose pixels pass the whole gate
 */
export function runtimeScenario(A, B, ids, pixelPass) {
  const byId = (/** @type {RuntimeRecord} */ R) => new Map(R.rows.map((r) => [r.id, r.runtime]));
  const ra = byId(A);
  const rb = byId(B);
  const both = ids.filter((id) => ra.has(id) && rb.has(id));
  /** @type {{ id: string, verdict: Verdict, pixels: boolean, a: Signals, b: Signals }[]} */
  const stories = [];
  for (const id of both) {
    const a = signals(ra.get(id));
    const b = signals(rb.get(id));
    const v = verdict(a, b);
    if (v) stories.push({ id, verdict: v, pixels: pixelPass.has(id), a, b });
  }
  const pick = (/** @type {(s: (typeof stories)[number]) => boolean} */ f) =>
    listed(stories.filter(f).map((s) => ({ id: s.id, a: s.a.errors, b: s.b.errors })));
  const bs = both.map((id) => signals(rb.get(id)));
  return {
    entries: both.length,
    fp: pick((s) => s.verdict === 'fp' && s.pixels),
    consistent: pick((s) => s.verdict === 'consistent'),
    // B's rows: the alerts, which never fail.
    warnings: count(bs, (s) => s.warningCount > 0),
    longTasks: count(bs, (s) => s.longTasks > 0),
    longestMs: bs.reduce((m, s) => Math.max(m, s.longestMs), 0),
    unread: count(bs, (s) => s.unread),
    stories,
  };
}
/** @typedef {ReturnType<typeof runtimeScenario>} RuntimeScenario */

/**
 * A scenario's list: how many, and the first `LIST` as `id: message`, the message the first that
 * only one run said, else B's first.
 * @param {{ id: string, a: string[], b: string[] }[]} xs
 */
export const listed = (xs) => ({
  count: xs.length,
  ids: xs.slice(0, LIST).map((x) => `${x.id}: ${changedErrors(x.a, x.b)[0] ?? x.b[0]}`),
});

/**
 * The false-positive rate over the scenarios measured: their `fp` of what they compared.
 * @template S
 * @param {(S | null)[]} xs each scenario's measure, null when it has none
 * @param {(s: S) => { fp: number, compared: number }} of
 */
export function rateOf(xs, of) {
  const measured = /** @type {S[]} */ (xs.filter((s) => s != null)).map(of);
  const fp = measured.reduce((n, s) => n + s.fp, 0);
  const compared = measured.reduce((n, s) => n + s.compared, 0);
  return { fp, compared, scenarios: measured.length, pct: compared ? (100 * fp) / compared : 0 };
}

/**
 * Every run's counts, and every message over the runs of its suite: in how many runs, and of how
 * many, it appeared, overall and per platform (OS and architecture), and on how many stories.
 * `flaky` when, on some platform, it appeared in some of that platform's runs and not all: a
 * message every macOS run says and no Linux run does is the platform's, not flaky. Errors first,
 * then the flaky ones, then by fewest runs, then by text. Each message keeps its `source`
 * (`exception`, `rejection`, `console`, `react`) apart from its text.
 * @param {{ suite: string, platform: string, run: string, record: RuntimeRecord }[]} runs
 */
export function tally(runs) {
  /**
   * @type {Map<string, { suite: string, kind: 'error' | 'warning', source: string,
   *   message: string, runs: Set<string>, byPlatform: Map<string, number>, stories: Set<string> }>}
   */
  const seen = new Map();
  /** Runs per suite, and per suite and platform. */
  /** @type {Map<string, number>} */
  const of = new Map();
  const bump = (/** @type {Map<string, number>} */ m, /** @type {string} */ k) =>
    m.set(k, (m.get(k) ?? 0) + 1);
  const perRun = runs.map(({ suite, platform, run, record }) => {
    bump(of, suite);
    bump(of, `${suite}\0${platform}`);
    for (const { id, runtime } of record.rows)
      for (const [kind, list] of /** @type {const} */ ([
        ['error', runtime?.errors ?? []],
        ['warning', runtime?.warnings ?? []],
      ]))
        for (const { source, message } of list) {
          const k = `${suite}\0${kind}\0${source}\0${message}`;
          const m = seen.get(k) ?? {
            suite,
            kind,
            source,
            message,
            runs: new Set(),
            byPlatform: /** @type {Map<string, number>} */ (new Map()),
            stories: new Set(),
          };
          // A run counts once, however many of its stories said the message.
          if (!m.runs.has(run)) bump(m.byPlatform, platform);
          m.runs.add(run);
          m.stories.add(id);
          seen.set(k, m);
        }
    const xs = record.rows.map((r) => signals(r.runtime));
    return {
      suite,
      platform,
      run,
      entries: xs.length,
      errors: count(xs, (s) => s.errorCount > 0),
      warnings: count(xs, (s) => s.warningCount > 0),
      longTasks: count(xs, (s) => s.longTasks > 0),
      longestMs: xs.reduce((m, s) => Math.max(m, s.longestMs), 0),
      unread: count(xs, (s) => s.unread),
      summary: record.summary,
    };
  });
  const messages = [...seen.values()]
    .map((m) => {
      const platforms = [...m.byPlatform]
        .map(([platform, n]) => ({ platform, runs: n, of: of.get(`${m.suite}\0${platform}`) ?? 0 }))
        .sort((x, y) => x.platform.localeCompare(y.platform));
      return {
        suite: m.suite,
        kind: m.kind,
        source: m.source,
        message: m.message,
        runs: m.runs.size,
        of: of.get(m.suite) ?? 0,
        platforms,
        stories: m.stories.size,
        flaky: platforms.some((p) => p.runs < p.of),
      };
    })
    .sort(
      (x, y) =>
        (x.kind === y.kind ? 0 : x.kind === 'error' ? -1 : 1) ||
        Number(y.flaky) - Number(x.flaky) ||
        x.runs - y.runs ||
        text(x).localeCompare(text(y))
    );
  return { runs: perRun, messages };
}

/**
 * `tally`, and the false-positive rate over the scenarios: their `fp` stories of the stories they
 * compared.
 * @param {Parameters<typeof tally>[0]} runs
 * @param {{ runtime: RuntimeScenario | null }[]} scenarios
 */
export const runtimeTotals = (runs, scenarios) => ({
  rate: rateOf(
    scenarios.map((s) => s.runtime),
    (x) => ({ fp: x.fp.count, compared: x.entries })
  ),
  ...tally(runs),
});
/** @typedef {ReturnType<typeof runtimeTotals>} RuntimeTotals */

/** Markdown cells hold no pipe or line break: backslashes are escaped first, then pipes. */
export const cell = (/** @type {string} */ s) =>
  s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s+/g, ' ');

/** A message's runs per platform, for a table cell: `linux-x64 1 of 2 · darwin-arm64 2 of 2`. */
export const perPlatform = (
  /** @type {{ platforms: { platform: string, runs: number, of: number }[] }} */ m
) => m.platforms.map((p) => `${p.platform} ${p.runs} of ${p.of}`).join(' · ');

/**
 * A table of every message (the first 40; the rest are in the JSON), after its intro; none when
 * there is no message.
 * @template M
 * @param {string} intro
 * @param {[string, string]} head the header and its alignment row
 * @param {M[]} messages
 * @param {(m: M) => string} row
 * @returns {string[]}
 */
export function messageTable(intro, head, messages, row) {
  if (!messages.length) return [];
  const more = messages.length - 40;
  return [
    intro,
    '',
    ...head,
    ...messages.slice(0, 40).map(row),
    ...(more > 0 ? ['', `… ${more} more in the JSON.`] : []),
    '',
  ];
}

/**
 * A folded list of false positives under its title; none when the list is empty.
 * @param {string} title
 * @param {string[]} items
 * @returns {string[]}
 */
export const fpDetails = (title, items) =>
  items.length ? [`<details><summary>${title}</summary>`, '', ...items, '', '</details>', ''] : [];

/**
 * The report's runtime tables, for its Markdown.
 * @param {RuntimeTotals | null} t
 * @param {{ suite: string, kind: string, a: string, b: string,
 *   runtime: RuntimeScenario | null }[]} scenarios
 * @returns {string[]}
 */
export function runtimeMarkdown(t, scenarios) {
  const head = '### Runtime gate: false positives on the same stories';
  if (!t?.runs.length)
    return [
      head,
      '',
      'Not recorded: no run has a runtime record (renders by an earlier gate-noise, or only suites whose check keeps none).',
      '',
    ];
  const r = t.rate;
  const lines = [
    head,
    '',
    `**${r.fp} of ${r.compared}** stories compared (${r.pct.toFixed(2)}%, over ${r.scenarios} scenarios) pass on their pixels but have a runtime error in one run that the other run's page did not have: a false positive of the run that has it. Consistent: the same errors in both runs, for a person to judge. Warnings, long tasks and pages not read are B's rows with one: alerts, never a failure.`,
    '',
    '| Suite | Scenario | A → B | Stories | FP runtime | Consistent | Warnings | Long tasks | Longest ms | Unread |',
    '|---|---|---|---:|---:|---:|---:|---:|---:|---:|',
    ...scenarios.flatMap((s) => {
      const x = s.runtime;
      return x
        ? [
            `| ${s.suite} | ${s.kind} | ${s.a} → ${s.b} | ${x.entries} | ${x.fp.count} | ${x.consistent.count} | ${x.warnings} | ${x.longTasks} | ${Math.round(x.longestMs)} | ${x.unread} |`,
          ]
        : [];
    }),
    '',
    'Each run, as its check wrote it: stories with an error, with a warning, with a long task, not read; and the summary’s `runtimeErrors` · `runtimeWarnings`.',
    '',
    '| Suite | Run | Stories | Errors | Warnings | Long tasks | Longest ms | Unread | Summary |',
    '|---|---|---:|---:|---:|---:|---:|---:|---|',
    ...t.runs.map(
      (x) =>
        `| ${x.suite} | ${x.run} | ${x.entries} | ${x.errors} | ${x.warnings} | ${x.longTasks} | ${Math.round(x.longestMs)} | ${x.unread} | ${x.summary.runtimeErrors} · ${x.summary.runtimeWarnings} |`
    ),
    '',
  ];
  lines.push(
    ...messageTable(
      'Every message: in how many runs of the suite, per platform, and on how many stories; flaky when a platform has it in some of its runs, not all.',
      [
        '| Suite | Kind | Message | Runs | Per platform | Stories | Flaky |',
        '|---|---|---|---:|---|---:|---|',
      ],
      t.messages,
      (m) =>
        `| ${m.suite} | ${m.kind} | ${cell(text(m))} | ${m.runs} of ${m.of} | ${perPlatform(m)} | ${m.stories} | ${m.flaky ? 'yes' : ''} |`
    ),
    ...fpDetails(
      'Runtime false positives',
      scenarios.flatMap((s) =>
        (s.runtime?.fp.ids ?? []).map((x) => `- ${s.suite} ${s.a} → ${s.b}: ${cell(x)}`)
      )
    )
  );
  return lines;
}
