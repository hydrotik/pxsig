/**
 * steps.mjs — a run's steps as they happen, one at a time (term.mjs `progress`).
 *
 * On a terminal (pretty): one line per step, a spinner while it runs, then ✓ or ✗ and its time; a
 * counted step shows a bar, its count and what it is on. Plain (CI, a pipe, an assistant): one line
 * on stderr when a step starts and one, with its time, when it ends; no ANSI, no carriage returns.
 * JSON: nothing. Used by `pxsig check --full` (check/steps.mjs) and the pxsig repository's
 * `pnpm screens:check` (scripts/lib/screens-progress.mjs).
 */
import { progress } from './term.mjs';

/** @import { Format, Progress } from '../types/t2.js' */
/** @typedef {{ done: number, total: number }} StepCount */

/**
 * The steps of one run. While one runs, `log` prints above its spinner; `end` closes a running
 * step as failed, before an exit.
 * @param {{ format: Format, column?: number }} options `column`: the width of a step's text, so
 *   the times of consecutive steps line up
 */
export function stepRunner({ format, column = 72 }) {
  /** @type {Progress | null} */
  let current = null;
  /**
   * A step, ended by `done`. `tick` moves its count; `detail` names what the count is on.
   * @template {StepCount} C
   * @param {string} label
   * @param {(count: C) => string | undefined} [detail]
   */
  const step = (label, detail) => {
    const p = progress(format, label, { column });
    current = p;
    const count = /** @type {C} */ ({ done: 0, total: 0 });
    return {
      count,
      /** @param {C} c */
      tick: (c) => (Object.assign(count, c), p.count(count.done, count.total, detail?.(count))),
      /**
       * @param {string | null} [msg] the step's last line (its label when absent)
       * @param {boolean} [ok]
       */
      done: (msg, ok = true) => ((current = null), p.done(msg, ok)),
    };
  };
  return {
    format,
    step,
    /** Whether a step is running (its spinner on the line). */
    running: () => current !== null,
    log: (/** @type {string} */ m) => (current ? current.log(m) : console.log(m)),
    /**
     * A step around `run`, which moves its count; `end` names its result and whether it passed.
     * A step that throws ends failed.
     * @template T
     * @template {StepCount} C
     * @param {string} label
     * @param {(tick: (c: C) => void) => Promise<T>} run
     * @param {(r: T, count: C) => [string, boolean]} end
     * @param {(count: C) => string | undefined} [detail]
     */
    async run(label, run, end, detail) {
      const s = step(label, detail);
      try {
        const r = await run(s.tick);
        s.done(...end(r, s.count));
        return r;
      } catch (err) {
        s.done(label, false);
        throw err;
      }
    },
    end() {
      current?.done(null, false);
      current = null;
    },
  };
}

/** @typedef {ReturnType<typeof stepRunner>} Steps */
