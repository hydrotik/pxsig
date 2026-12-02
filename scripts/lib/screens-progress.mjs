/**
 * screens-progress.mjs — the steps of `pnpm screens:check` as they run (lib/term.mjs `progress`).
 *
 * On a terminal (pretty): one line per step, a spinner while it runs, then ✓ or ✗ and its time;
 * a rendering step shows a bar, its count and the screen it is on. Elsewhere (CI, a pipe: plain):
 * one line when a step starts and one, with its time, when it ends; no ANSI, no carriage returns.
 *
 * The container's start is timed from the host: scripts/screens-container.mjs passes the time it
 * started Docker (STARTED_ENV), and the check's first line says how long the container took to
 * reach it (a pull when the image is missing, the container's start, node's).
 */
import { painter, pickFormat, progress, stepLine } from '../../packages/pxsig/src/lib/term.mjs';

/** @import { Format, Progress } from '../../packages/pxsig/src/types/t2.js' */
/** @typedef {{ done: number, total: number, feature?: string, index?: number, theme?: string }} ScreenCount */

/** The host's start time, in ms since the epoch, passed to the container. */
export const STARTED_ENV = 'PXSIG_SCREENS_STARTED';
/** The width of a step's text: the times of consecutive steps line up. */
const COLUMN = 72;

/**
 * The format the steps print in: pretty on a terminal that is not CI or an assistant. In the
 * container a terminal exists only when the host passed one (scripts/screens-container.mjs).
 * @param {NodeJS.ProcessEnv} [e]
 * @param {boolean} [tty] stdout and stderr are both terminals
 */
export const stepFormat = (
  e = process.env,
  tty = Boolean(process.stdout.isTTY && process.stderr.isTTY)
) => pickFormat({}, { e, tty });

/**
 * The run's first line, printed on the host: the image (its tag, without the digest) and platform.
 * @param {Format} format
 * @param {string} image
 * @param {string} platform
 */
export function headerLine(format, image, platform) {
  const p = painter(format);
  return `${p.bold('pxsig screens')}${p.gray(` · container ${image.split('@')[0]} (${platform})`)}`;
}

/**
 * The line saying the container started, `ms` after the host started Docker.
 * @param {Format} format
 * @param {number} ms
 */
export function startedLine(format, ms) {
  const time = `${(Math.max(0, ms) / 1000).toFixed(1)} s`;
  if (format !== 'pretty') return `Container started (${time})`;
  const p = painter(format);
  return stepLine(p.green('✓'), 'Container started', time, { column: COLUMN, paint: p.gray });
}

/**
 * What a counted step shows on: `shell.top-bar 3 · light`, or nothing before the first screen.
 * @param {ScreenCount} s
 */
export const screenDetail = (s) =>
  s.feature ? `${s.feature} ${(s.index ?? 0) + 1} · ${s.theme}` : undefined;

/**
 * The run's steps. While one runs, `log` prints above its spinner; `end` closes a running step as
 * failed, before an exit.
 * @param {{ format?: Format, e?: NodeJS.ProcessEnv, now?: () => number }} [options]
 */
export function screenSteps({ format = stepFormat(), e = process.env, now = Date.now } = {}) {
  /** @type {Progress | null} */
  let current = null;
  /** @param {string} label */
  const step = (label) => {
    const p = progress(format, label, { column: COLUMN });
    current = p;
    /** @type {ScreenCount} */
    const count = { done: 0, total: 0 };
    return {
      count,
      /** @param {ScreenCount} s */
      screen: (s) => (Object.assign(count, s), p.count(s.done, s.total, screenDetail(s))),
      /**
       * @param {string} msg
       * @param {boolean} [ok]
       */
      done: (msg, ok = true) => ((current = null), p.done(msg, ok)),
    };
  };
  return {
    format,
    step,
    log: (/** @type {string} */ m) => (current ? current.log(m) : console.log(m)),
    /** The container's start, when the host passed its time. */
    started() {
      const t = Number(e[STARTED_ENV]);
      if (t > 0 && format !== 'json') process.stderr.write(`${startedLine(format, now() - t)}\n`);
    },
    /**
     * A step around `run`, which hears each screen; `end` names its result and whether it passed.
     * A step that throws ends failed.
     * @template T
     * @param {string} label
     * @param {(screen: (s: ScreenCount) => void) => Promise<T>} run
     * @param {(r: T, count: ScreenCount) => [string, boolean]} end
     */
    async run(label, run, end) {
      const s = step(label);
      try {
        const r = await run(s.screen);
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

/**
 * A rendering step's end: `Rendered 38/40`, passed when every screen rendered.
 * @param {string} label
 * @param {{ rendered?: boolean }[]} screens
 * @returns {[string, boolean]}
 */
export function rendered(label, screens) {
  const n = screens.filter((x) => x.rendered).length;
  return [`${label} ${n}/${screens.length}`, n === screens.length];
}

/**
 * The stability pass's end (lib/screens-repeat.mjs): `Stability pass 40/40 · identical`, or how
 * many screens differ between the two passes; passed with no problem.
 * @param {{ failed: unknown[], allowed: unknown[], problems: string[] }} v
 * @param {ScreenCount} count pass 2's
 * @returns {[string, boolean]}
 */
export function stability(v, count) {
  const differ = v.failed.length + v.allowed.length;
  return [
    `Stability pass ${count.done}/${count.total} · ${differ ? `${differ} differ` : 'identical'}`,
    !v.problems.length,
  ];
}
