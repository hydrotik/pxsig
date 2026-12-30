/**
 * install-smoke.mjs — scripts/install-smoke.mjs's command line, read with lib/flags.mjs:
 * `--engine` without its value (`--engine --keep` among them) or an unknown flag is a usage
 * error, exit 2.
 */
import { flags } from './flags.mjs';

export const USAGE = 'usage: node scripts/install-smoke.mjs [--engine <pxsig binary>] [--keep]';

/** @param {string[]} argv the arguments after the script */
export const smokeArgs = (argv) =>
  flags(argv, { engine: { type: 'string' }, keep: { type: 'boolean', default: false } }, USAGE)
    .values;
