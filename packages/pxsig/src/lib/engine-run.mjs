/**
 * engine-run.mjs — engine calls that always end.
 *
 * `runEngine` is one engine command (`pxsig check`'s trim, compare, report…). It replaces a
 * spawnSync with no timeout, which waits inside a private event loop until that loop has seen the
 * engine exit. A spawnSync `timeout` would not be enough: its timer runs on the same private loop,
 * and after it kills the engine spawnSync still waits for the exit to be reported (node's
 * src/spawn_sync.cc closes the child's handle only in its exit callback), so an exit the
 * loop never sees (an engine left a zombie, never reaped) blocks the process for good, at 0% CPU.
 * Here the wait is a promise on the main loop, settled by the first of:
 *
 *   - 'close': the engine exited and its output ended (its status or signal, and the output);
 *   - 'error': it could not start;
 *   - the deadline (`PXSIG_ENGINE_TIMEOUT_MS`, default 30 minutes): it is killed;
 *   - more output than `maxBuffer`: it is killed;
 *   - stdout and stderr both ended and no exit reported within `graceMs`: it is killed. No more
 *     output can come, and only its exit is missing (an exit that is never reported).
 *
 * `onEngineGone` is the same for a long-lived `pxsig serve` session (lib/integrity/context.mjs,
 * serve/engine.mjs): it reports, once, the first sign that the engine can answer nothing more.
 */
import { spawn } from './spawn.mjs';
/** @typedef {ReturnType<typeof spawn>} ChildProcess */

/** The default deadline of one engine command: 30 minutes. */
export const ENGINE_TIMEOUT_MS = 30 * 60_000;
/** After a one-shot engine's output ends, how long its exit may take to be reported. */
export const EXIT_GRACE_MS = 10_000;
/** After a session's stdout ends, how long its exit may take (to report its code or signal). */
export const SESSION_GRACE_MS = 2_000;

/**
 * The deadline of one engine command: `PXSIG_ENGINE_TIMEOUT_MS` when it is a positive number of
 * milliseconds, else the default.
 * @param {NodeJS.ProcessEnv} [env]
 */
export function engineTimeoutMs(env = process.env) {
  const n = Number(env.PXSIG_ENGINE_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : ENGINE_TIMEOUT_MS;
}

/** @param {number} ms */
const span = (ms) =>
  ms >= 60_000 && ms % 60_000 === 0
    ? `${ms / 60_000} min`
    : ms >= 1000
      ? `${ms / 1000} s`
      : `${ms} ms`;

/**
 * @typedef {{ stdout: string, stderr: string, status: number | null, signal: NodeJS.Signals | null, error: (Error & { code?: string }) | null }} EngineRun
 */

/**
 * Run the engine once and collect its output; never rejects (a failure is in `error`).
 * @param {string} bin
 * @param {string[]} args
 * @param {{ cwd?: string, timeoutMs?: number, graceMs?: number, maxBuffer?: number }} [opts]
 * @returns {Promise<EngineRun>}
 */
export function runEngine(bin, args, opts = {}) {
  const {
    cwd,
    timeoutMs = engineTimeoutMs(),
    graceMs = EXIT_GRACE_MS,
    maxBuffer = 512 * 1024 * 1024,
  } = opts;
  return new Promise((resolve) => {
    /** @type {Buffer[]} */
    const out = [];
    /** @type {Buffer[]} */
    const err = [];
    let size = 0;
    let ended = 0;
    /** @type {ChildProcess} */
    let proc;
    /** @type {NodeJS.Timeout | undefined} */
    let grace;
    let done = false;
    /**
     * @param {number | null} status
     * @param {NodeJS.Signals | null} signal
     * @param {(Error & { code?: string }) | null} error
     */
    const finish = (status, signal, error) => {
      if (done) return;
      done = true;
      clearTimeout(deadline);
      clearTimeout(grace);
      if (error && proc) {
        // Killed, and let go of: an exit that is never reported must not keep this process alive.
        proc.kill('SIGKILL');
        proc.unref();
        proc.stdout?.destroy();
        proc.stderr?.destroy();
      }
      const text = (/** @type {Buffer[]} */ b) => Buffer.concat(b).toString('utf8');
      resolve({ stdout: text(out), stderr: text(err), status, signal, error });
    };
    const fault = (/** @type {string} */ code, /** @type {string} */ message) =>
      Object.assign(new Error(message), { code });
    const deadline = setTimeout(
      () =>
        finish(
          null,
          null,
          fault(
            'ETIMEDOUT',
            `still running after ${span(timeoutMs)}, killed (PXSIG_ENGINE_TIMEOUT_MS sets the limit)`
          )
        ),
      timeoutMs
    );
    try {
      proc = spawn(bin, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      // A program pxsig does not start (lib/spawn.mjs).
      finish(null, null, /** @type {Error} */ (e));
      return;
    }
    /** @param {Buffer[]} into */
    const collect = (into) => (/** @type {Buffer} */ b) => {
      size += b.length;
      if (size > maxBuffer)
        finish(null, null, fault('ENOBUFS', `wrote more than ${maxBuffer} bytes, killed`));
      else into.push(b);
    };
    const eof = () => {
      if (++ended === 2)
        grace = setTimeout(
          () =>
            finish(
              null,
              null,
              fault(
                'EXITLOST',
                `closed its output, but its exit was not reported within ${span(graceMs)}; killed`
              )
            ),
          graceMs
        );
    };
    // stdio[1] and [2] are pipes, so neither stream is null.
    for (const [s, into] of /** @type {const} */ ([
      [proc.stdout, out],
      [proc.stderr, err],
    ])) {
      s?.on('data', collect(into));
      s?.on('end', eof);
    }
    proc.on('error', (e) => finish(null, null, e));
    proc.on('close', (code, signal) => finish(code, signal, null));
  });
}

/**
 * Why an engine command's result cannot be used (it could not run, was killed, timed out, or
 * ended by a signal), or null. Its exit status is the caller's to judge.
 * @param {string[]} args
 * @param {EngineRun} r
 * @returns {string | null}
 */
export function engineFault(args, r) {
  const cmd = `pxsig ${args[0]}`;
  if (r.error) return `${cmd} did not finish: ${r.error.message}`;
  if (r.signal)
    return `${cmd} was ended by ${r.signal}${r.stderr.trim() ? `: ${r.stderr.trim()}` : ''}`;
  return null;
}

/**
 * `p`, marked handled where it is made: a request the engine's end rejects (a timer, its exit) may
 * reject before its caller awaits it, and an unhandled rejection ends the process. The caller still
 * receives the rejection when it awaits `p`.
 * @template T
 * @param {Promise<T>} p
 * @returns {Promise<T>}
 */
export function handled(p) {
  p.catch(() => {});
  return p;
}

/**
 * Calls `gone(error)` once, at the first sign that a long-lived `pxsig serve` can answer nothing
 * more: it exited (its code, or the signal that ended it), could not start, stopped reading its
 * input (a write fails, EPIPE), or closed its output. After its output ends, its exit has
 * `graceMs` to be reported (so the error names its code or signal); after that it is killed and
 * reported gone without one.
 * @param {ChildProcess} proc
 * @param {(e: Error) => void} gone
 * @param {{ graceMs?: number }} [opts]
 */
export function onEngineGone(proc, gone, { graceMs = SESSION_GRACE_MS } = {}) {
  let done = false;
  /** @type {NodeJS.Timeout | undefined} */
  let grace;
  const end = (/** @type {Error} */ e) => {
    clearTimeout(grace);
    if (done) return;
    done = true;
    gone(e);
  };
  proc.on('error', end);
  proc.on('exit', (code, signal) => end(new Error(`pxsig serve exited (${signal ?? code})`)));
  proc.stdin?.on('error', (e) => {
    proc.kill('SIGKILL');
    end(
      new Error(
        `pxsig serve stopped reading its input (${/** @type {NodeJS.ErrnoException} */ (e).code ?? e.message})`
      )
    );
  });
  proc.stdout?.on('end', () => {
    if (done) return;
    grace = setTimeout(() => {
      proc.kill('SIGKILL');
      proc.unref();
      end(
        new Error(
          `pxsig serve closed its output, but its exit was not reported within ${span(graceMs)}; killed`
        )
      );
    }, graceMs);
  });
}
