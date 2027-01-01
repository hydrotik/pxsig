/**
 * noise-shared.mjs — what the runtime (lib/noise-runtime.mjs) and page-exception
 * (lib/noise-page-errors.mjs) halves of `tools/gate-noise.mjs` share, and the pixel half's report
 * (lib/noise-compare.mjs) with them: the record files `render` writes beside a run's renders, the
 * false-positive rule (`changedErrors`), a scenario's list and the rate over scenarios, and the
 * Markdown helpers of the report's tables. Imports neither half. No file is read here but by
 * `readRecord`.
 */
import { existsSync, readFileSync } from 'node:fs';
/** @import { RuntimeSignals } from '../../packages/pxsig/src/types.js' */

/**
 * @typedef {{ id: string, runtime?: RuntimeSignals }} RuntimeRow
 * @typedef {{
 *   summary: { runtimeErrors: number, runtimeWarnings: number, runtimeGate: string | null },
 *   rows: RuntimeRow[]
 * }} RuntimeRecord
 * @typedef {{ id: string, errors: string[], unread?: true }} ScreenErrors
 * @typedef {{ screens: ScreenErrors[] }} PageErrorRecord
 * @typedef {{ runtime: RuntimeRecord, 'page-errors': PageErrorRecord }} Records
 */

/** How many ids a list keeps in the report. */
const LIST = 8;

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

/**
 * The false-positive rule of the runtime and the page-exception tables. The content is the same in
 * every run, so an error message one run's page said and the other's did not comes and goes: a
 * false positive of the run that said it, in either direction. This returns those messages, by
 * text: B's that A lacks, then A's that B lacks. Only the messages listed are compared: the count
 * of those past the first 10 (`more`) is no evidence of a new one. A page one run did not read in
 * full (`unread`) is no evidence either: its messages are not compared, and the pair is not counted
 * as compared. The runtime tables count it as an alert, the page-exception tables as unread,
 * neither a false positive nor consistent (the callers check this before they call).
 * @param {readonly string[]} a
 * @param {readonly string[]} b
 */
export const changedErrors = (a, b) => {
  const inA = new Set(a);
  const inB = new Set(b);
  return [...new Set([...b.filter((m) => !inA.has(m)), ...a.filter((m) => !inB.has(m))])];
};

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
