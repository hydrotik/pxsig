/**
 * react-parity-flags.mjs — scripts/react-parity.mjs's command line, read with lib/flags.mjs:
 * `--fetch <dir>`, or `--engine <pxsig>` with `--fixtures <dir>` and `--update`.
 */
import { flags } from './flags.mjs';

export const USAGE = [
  'usage: node scripts/react-parity.mjs --fetch <dir>',
  '       node scripts/react-parity.mjs --engine <pxsig> [--fixtures <dir>] [--update]',
].join('\n');

/** @param {string[]} argv the arguments after the script */
export function parityArgs(argv) {
  return flags(
    argv,
    {
      fetch: { type: 'string' },
      engine: { type: 'string' },
      fixtures: { type: 'string' },
      update: { type: 'boolean', default: false },
    },
    USAGE
  ).values;
}
