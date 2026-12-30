/**
 * install-smoke-flags.mjs — scripts/install-smoke.mjs's command line, read with lib/flags.mjs:
 * `--engine` without its value (`--engine --keep` among them), an empty `--engine` or an unknown
 * flag is a usage error, exit 2.
 */
import { flags } from './flags.mjs';

export const USAGE = 'usage: node scripts/install-smoke.mjs [--engine <pxsig binary>] [--keep]';

/** @param {string[]} argv the arguments after the script */
export function smokeArgs(argv) {
  const { values } = flags(
    argv,
    { engine: { type: 'string' }, keep: { type: 'boolean', default: false } },
    USAGE
  );
  if (values.engine === '') {
    console.error(USAGE);
    process.exit(2);
  }
  return values;
}
