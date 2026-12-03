/**
 * check/steps.mjs — the steps of `pxsig check --full` as they run (lib/steps.mjs): Storybook, the
 * browser, rendering (a bar, the count and the entry it is on), writing baselines under `--update`,
 * comparing with baselines, each retry, and the report. All on stderr; stdout keeps the `[check]`
 * lines as they were.
 *
 * The CLI (cli/check.mjs) passes the format in STEPS_ENV: pretty on a terminal (stdout and stderr)
 * outside CI and assistants, plain elsewhere, json under `--json`. Without it (check.mjs run by
 * the MCP tools or a repair, its output read back) nothing is printed.
 */
import { stepRunner } from '../lib/steps.mjs';
/** @import { Format } from '../types/t2.js' */
/** @import { EnvRecord } from '../types.js' */
/** @import { StepCount } from '../lib/steps.mjs' */
/** @typedef {StepCount & { entry?: { id: string, story?: string, mode?: string } }} EntryCount */

/** The variable the CLI names the steps' format in. */
export const STEPS_ENV = 'PXSIG_CHECK_STEPS';
/** The width of a step's text: the times of consecutive steps line up. */
const COLUMN = 72;

/**
 * The steps' format: as the CLI passed it, else none (json).
 * @param {NodeJS.ProcessEnv} [e]
 * @returns {Format}
 */
export function stepsFormat(e = process.env) {
  const f = e[STEPS_ENV];
  return f === 'pretty' || f === 'plain' ? f : 'json';
}

/**
 * The check's steps. In pretty mode a line the check prints (console, stdout or stderr) first
 * clears the spinner's line, which redraws below it.
 * @param {{ format?: Format, con?: Pick<Console, 'log' | 'error' | 'warn'> }} [options]
 */
export function checkSteps({ format = stepsFormat(), con = console } = {}) {
  const steps = stepRunner({ format, column: COLUMN });
  if (format === 'pretty')
    for (const k of /** @type {const} */ (['log', 'error', 'warn'])) {
      const write = con[k].bind(con);
      con[k] = (/** @type {unknown[]} */ ...a) => {
        if (steps.running()) process.stderr.write('\r\x1b[2K');
        write(...a);
      };
    }
  return steps;
}

/**
 * What the rendering step is on: `datagrid--tree · dark`.
 * @param {EntryCount} c
 */
export const entryDetail = (c) =>
  c.entry ? [c.entry.story ?? c.entry.id, c.entry.mode].filter(Boolean).join(' · ') : undefined;

/**
 * The Storybook step's end: ready (`· static build` when the check serves one), or failed when
 * its index is unreachable or broken (the setup error follows).
 * @param {{ index: { healthy: boolean }, served: boolean }} sb
 * @returns {[string, boolean]}
 */
export const storybookReady = ({ index, served }) =>
  index.healthy
    ? [`Storybook ready${served ? ' · static build' : ''}`, true]
    : ['Storybook', false];

/**
 * The browser step's end: `Browser ready · chromium 145.0.7632.6`.
 * @param {Record<string, EnvRecord>} envs
 * @returns {[string, boolean]}
 */
export function browserReady(envs) {
  const names = Object.values(envs).map((e) =>
    [e.browser.name, e.browser.version].filter(Boolean).join(' ')
  );
  return [names.length ? `Browser ready · ${names.join(', ')}` : 'Browser ready', true];
}

/**
 * A rendering step's end: `Rendered 1190/1190`, passed when every entry rendered.
 * @param {{ error?: string | null }[]} results
 * @param {string} [label]
 * @returns {[string, boolean]}
 */
export function rendered(results, label = 'Rendered') {
  const n = results.filter((r) => !r.error).length;
  return [`${label} ${n}/${results.length}`, n === results.length];
}

/**
 * The comparison's end, before any retry: `Compared with baselines · 1074 match · 2 not matching`.
 * @param {{ results: { pass?: boolean | null }[] }} out the engine's answer
 * @returns {[string, boolean]}
 */
export function compared(out) {
  const match = out.results.filter((r) => r.pass === true).length;
  return [
    `Compared with baselines · ${match} match · ${out.results.length - match} not matching`,
    true,
  ];
}

/**
 * A retry's end: `Retry 1 · 3 re-rendered · 1 passed`.
 * @param {number} attempt
 * @param {number} failing
 * @param {number} passed
 * @returns {[string, boolean]}
 */
export const retried = (attempt, failing, passed) => [
  `Retry ${attempt} · ${failing} re-rendered · ${passed} passed`,
  true,
];

/**
 * The baselines step's end under `--update`: `Wrote 1190 baselines`, failed when any failed.
 * @param {{ stories: number, failed: number }} summary the engine's
 * @returns {[string, boolean]}
 */
export const wrote = ({ stories, failed }) => [
  `Wrote ${stories - failed} baselines${failed ? ` · ${failed} failed` : ''}`,
  !failed,
];
