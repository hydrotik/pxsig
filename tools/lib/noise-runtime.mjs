/**
 * noise-runtime.mjs — the runtime gate's false positives on renders of the same stories, beside
 * the pixel gate's (lib/noise-compare.mjs). `render` keeps, per run, what its check wrote about
 * each story's page (check.json's rows' `runtime` and its summary's runtime counts,
 * `runtimeRecord`); `compare` sets two runs side by side (`runtimeScenario`) and counts every
 * message over every run (`runtimeTotals`). The stories are the same in every run, so an error the
 * gate fails on is a false positive when the baseline run's page said none, or said other errors:
 * it comes and goes. Errors B's page said that A's also said are counted apart (`consistent`): the
 * story's own, or a message the gate reads the same way every time, for a person to judge.
 * Warnings, long tasks and pages not read are alerts: counted, never a failure. Pure functions on
 * the rows; no file is read here but by `readRuntime`.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { runtimeCounts } from '../../packages/pxsig/src/lib/runtime.mjs';
/** @import { RuntimeSignals } from '../../packages/pxsig/src/types.js' */

/**
 * @typedef {{ id: string, runtime?: RuntimeSignals }} RuntimeRow
 * @typedef {{
 *   summary: { runtimeErrors: number, runtimeWarnings: number, runtimeGate: string | null },
 *   rows: RuntimeRow[]
 * }} RuntimeRecord
 * @typedef {{ errors: string[], errorCount: number, warnings: string[], warningCount: number,
 *   longTasks: number, longestMs: number, unread: boolean }} Signals
 * @typedef {'fp' | 'consistent' | 'gone' | 'alerts'} Verdict
 */

/** How many story ids a list keeps in the report. */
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

/** A run's record file, beside its renders: `<suite>/run1.runtime.json`. */
export const runtimeFile = (/** @type {string} */ runDir) => `${runDir}.runtime.json`;

/**
 * A run's record, or null when it has none (a render from before runtime was recorded, or a suite
 * whose check records none).
 * @param {string} runDir
 * @returns {RuntimeRecord | null}
 */
export function readRuntime(runDir) {
  const f = runtimeFile(runDir);
  return existsSync(f) ? /** @type {RuntimeRecord} */ (JSON.parse(readFileSync(f, 'utf8'))) : null;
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
 * B's error messages that A's page did not say, by text. Only the messages listed are compared:
 * the count of those past the first 10 (`more`) is no evidence of a new one.
 * @param {Signals} a
 * @param {Signals} b
 */
export const newErrors = (a, b) => {
  const had = new Set(a.errors);
  return b.errors.filter((m) => !had.has(m));
};

/**
 * The runtime verdict on B's row against A's, the same story: `fp` B's page said an error A's did
 * not (A said none, or other ones); `consistent` B has errors, every one of them also A's; `gone`
 * A had errors and B none (B passes; A's errors were flaky); `alerts` no error in either, a
 * warning, long task or page not read in one; null nothing in either.
 * @param {Signals} a
 * @param {Signals} b
 * @returns {Verdict | null}
 */
export function verdict(a, b) {
  if (b.errorCount) return newErrors(a, b).length ? 'fp' : 'consistent';
  if (a.errorCount) return 'gone';
  return quiet(a) && quiet(b) ? null : 'alerts';
}

/** @param {Signals[]} xs @param {(s: Signals) => boolean} f */
const count = (xs, f) => xs.filter(f).length;

/**
 * One scenario's runtime: B's rows against A's for the stories both rendered. A false positive is a
 * story the runtime gate fails in B (`fp`, above) whose pixels pass the whole gate (`pixelPass`):
 * one that fails on its pixels too is the pixel gate's already. Lists every story with a signal in
 * either run, each run's signals beside its verdict.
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
  const pick = (/** @type {(s: (typeof stories)[number]) => boolean} */ f) => {
    const xs = stories.filter(f);
    // The first error B said that A did not, else B's first.
    const first = (/** @type {(typeof stories)[number]} */ s) =>
      newErrors(s.a, s.b)[0] ?? s.b.errors[0];
    return { count: xs.length, ids: xs.slice(0, LIST).map((s) => `${s.id}: ${first(s)}`) };
  };
  const bs = both.map((id) => signals(rb.get(id)));
  return {
    entries: both.length,
    fp: pick((s) => s.verdict === 'fp' && s.pixels),
    consistent: pick((s) => s.verdict === 'consistent'),
    gone: stories.filter((s) => s.verdict === 'gone').length,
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
 * Every run's counts, and every message over the runs of its suite: in how many runs, and of how
 * many, it appeared, overall and per platform (OS and architecture), and on how many stories.
 * `flaky` when, on some platform, it appeared in some of that platform's runs and not all: a
 * message every macOS run says and no Linux run does is the platform's, not flaky. Errors first,
 * then the flaky ones, then by fewest runs, then by text. The false-positive rate is over the
 * scenarios: their `fp` stories of the stories they compared.
 * @param {{ suite: string, platform: string, run: string, record: RuntimeRecord }[]} runs
 * @param {{ suite: string, runtime: RuntimeScenario | null }[]} scenarios
 */
export function runtimeTotals(runs, scenarios) {
  /**
   * @type {Map<string, { suite: string, kind: 'error' | 'warning', message: string,
   *   runs: Set<string>, byPlatform: Map<string, number>, stories: Set<string> }>}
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
    const ss = record.rows.map((r) => ({ id: r.id, s: signals(r.runtime) }));
    for (const { id, s } of ss)
      for (const [kind, list] of /** @type {const} */ ([
        ['error', s.errors],
        ['warning', s.warnings],
      ]))
        for (const message of list) {
          const k = `${suite}\0${kind}\0${message}`;
          const m = seen.get(k) ?? {
            suite,
            kind,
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
    const xs = ss.map((x) => x.s);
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
        x.message.localeCompare(y.message)
    );
  const measured = scenarios.flatMap((s) => (s.runtime ? [s.runtime] : []));
  const fp = measured.reduce((n, s) => n + s.fp.count, 0);
  const compared = measured.reduce((n, s) => n + s.entries, 0);
  return {
    rate: { fp, compared, scenarios: measured.length, pct: compared ? (100 * fp) / compared : 0 },
    runs: perRun,
    messages,
  };
}
/** @typedef {ReturnType<typeof runtimeTotals>} RuntimeTotals */

/** Markdown cells hold no pipe or line break: backslashes are escaped first, then pipes. */
export const cell = (/** @type {string} */ s) =>
  s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s+/g, ' ');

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
    `**${r.fp} of ${r.compared}** stories compared (${r.pct.toFixed(2)}%, over ${r.scenarios} scenarios) pass on their pixels but fail the runtime gate on an error in B that A's page did not have. Consistent: errors in B that A's page also had, for a person to judge. Gone: errors in A, none in B. Warnings, long tasks and pages not read are B's rows with one: alerts, never a failure.`,
    '',
    '| Suite | Scenario | A → B | Stories | FP runtime | Consistent | Gone | Warnings | Long tasks | Longest ms | Unread |',
    '|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...scenarios.flatMap((s) => {
      const x = s.runtime;
      return x
        ? [
            `| ${s.suite} | ${s.kind} | ${s.a} → ${s.b} | ${x.entries} | ${x.fp.count} | ${x.consistent.count} | ${x.gone} | ${x.warnings} | ${x.longTasks} | ${Math.round(x.longestMs)} | ${x.unread} |`,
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
  if (t.messages.length)
    lines.push(
      'Every message: in how many runs of the suite, per platform, and on how many stories; flaky when a platform has it in some of its runs, not all.',
      '',
      '| Suite | Kind | Message | Runs | Per platform | Stories | Flaky |',
      '|---|---|---|---:|---|---:|---|',
      ...t.messages
        .slice(0, 40)
        .map(
          (m) =>
            `| ${m.suite} | ${m.kind} | ${cell(m.message)} | ${m.runs} of ${m.of} | ${m.platforms.map((p) => `${p.platform} ${p.runs} of ${p.of}`).join(' · ')} | ${m.stories} | ${m.flaky ? 'yes' : ''} |`
        ),
      ...(t.messages.length > 40 ? ['', `… ${t.messages.length - 40} more in the JSON.`] : []),
      ''
    );
  const fps = scenarios.flatMap((s) =>
    (s.runtime?.fp.ids ?? []).map((x) => `- ${s.suite} ${s.a} → ${s.b}: ${cell(x)}`)
  );
  if (fps.length)
    lines.push(
      '<details><summary>Runtime false positives</summary>',
      '',
      ...fps,
      '',
      '</details>',
      ''
    );
  return lines;
}
