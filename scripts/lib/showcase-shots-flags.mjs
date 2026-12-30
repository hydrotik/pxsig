/**
 * showcase-shots-flags.mjs — scripts/showcase-shots.mjs's command line, read with lib/flags.mjs:
 * `--out` without its value (`--out --raw` among them), an empty `--out` or an unknown flag is a
 * usage error, exit 2.
 */
import { flags } from './flags.mjs';

export const USAGE = 'usage: node scripts/showcase-shots.mjs [--serve] [--out <dir>] [--raw]';

/** @param {string[]} argv the arguments after the script */
export function showcaseArgs(argv) {
  const { values } = flags(
    argv,
    {
      serve: { type: 'boolean', default: false },
      out: { type: 'string' },
      raw: { type: 'boolean', default: false },
    },
    USAGE
  );
  if (values.out === '') {
    console.error(USAGE);
    process.exit(2);
  }
  return values;
}
