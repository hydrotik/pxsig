/**
 * showcase-shots-flags.mjs — scripts/showcase-shots.mjs's command line, read with lib/flags.mjs:
 * `--serve`, `--out <dir>` and `--raw`.
 */
import { flags } from './flags.mjs';

export const USAGE = 'usage: node scripts/showcase-shots.mjs [--serve] [--out <dir>] [--raw]';

/** @param {string[]} argv the arguments after the script */
export function showcaseArgs(argv) {
  return flags(
    argv,
    {
      serve: { type: 'boolean', default: false },
      out: { type: 'string' },
      raw: { type: 'boolean', default: false },
    },
    USAGE
  ).values;
}
