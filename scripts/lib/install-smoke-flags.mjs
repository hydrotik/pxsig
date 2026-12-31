/**
 * install-smoke-flags.mjs — scripts/install-smoke.mjs's command line, read with lib/flags.mjs:
 * `--engine <pxsig binary>` and `--keep`.
 */
import { flags } from './flags.mjs';

export const USAGE = 'usage: node scripts/install-smoke.mjs [--engine <pxsig binary>] [--keep]';

/** @param {string[]} argv the arguments after the script */
export function smokeArgs(argv) {
  return flags(
    argv,
    { engine: { type: 'string' }, keep: { type: 'boolean', default: false } },
    USAGE
  ).values;
}
