/**
 * showcase-shots.mjs — scripts/showcase-shots.mjs's command line, read with lib/flags.mjs:
 * `--out` without its value (`--out --raw` among them) or an unknown flag is a usage error, exit 2.
 */
import { flags } from './flags.mjs';

export const USAGE = 'usage: node scripts/showcase-shots.mjs [--serve] [--out <dir>] [--raw]';

/** @param {string[]} argv the arguments after the script */
export const showcaseArgs = (argv) =>
  flags(
    argv,
    {
      serve: { type: 'boolean', default: false },
      out: { type: 'string' },
      raw: { type: 'boolean', default: false },
    },
    USAGE
  ).values;
