/**
 * lib/bounded-spawn.mjs — a program the test harnesses (scripts/examples/, scripts/live/) start
 * and wait for, with a deadline. spawnSync with no timeout waits for ever on a child that hangs, so
 * one stuck `pxsig check` held the screens run for hours; here a child still running after
 * `timeout` (default CHILD_MS) is killed with SIGKILL, and a child that timed out, could not start
 * or was ended by a signal throws. The harness's scripts end on a throw: as a crash (exit 2,
 * lib/crash.mjs) where they run under `asMain`.
 *
 * Zero dependencies.
 */
import { spawnSync } from 'node:child_process';

/** @import { SpawnSyncOptions, SpawnSyncReturns } from 'node:child_process' */

/**
 * The default deadline of one child: 20 minutes, above the slowest thing a harness starts (an
 * install, a Storybook build, a `pxsig check` of an example), so it only ends a child that hangs.
 */
export const CHILD_MS = 20 * 60_000;

/**
 * spawnSync with `encoding: 'utf8'`, a deadline and SIGKILL; throws when the child timed out, could
 * not start or was ended by a signal. Its exit status is the caller's to judge.
 * @param {string} cmd
 * @param {string[]} args
 * @param {SpawnSyncOptions} [opts]
 * @returns {SpawnSyncReturns<string>}
 */
export function spawnBounded(cmd, args, opts = {}) {
  const timeout = opts.timeout ?? CHILD_MS;
  const r = /** @type {SpawnSyncReturns<string>} */ (
    spawnSync(cmd, args, { encoding: 'utf8', killSignal: 'SIGKILL', ...opts, timeout })
  );
  const e = r.error;
  const why =
    e && 'code' in e && e.code === 'ETIMEDOUT'
      ? `still running after ${timeout / 1000} s, killed`
      : e
        ? e.message
        : r.signal
          ? `ended by ${r.signal}`
          : null;
  if (why) {
    const tail = (/** @type {string | null | undefined} */ s) =>
      String(s ?? '')
        .split('\n')
        .slice(-15)
        .join('\n');
    throw new Error(`${cmd} ${args.join(' ')}: ${why}\n${tail(r.stdout)}\n${tail(r.stderr)}`);
  }
  return r;
}
