/**
 * react-parity-flags.mjs — scripts/react-parity.mjs's command line, read with lib/flags.mjs: a
 * flag without its value (`--engine --update` among them), a flag given an empty value or an
 * unknown flag is a usage error, exit 2.
 */
import { flags } from './flags.mjs';

export const USAGE = [
  'usage: node scripts/react-parity.mjs --fetch <dir>',
  '       node scripts/react-parity.mjs --engine <pxsig> [--fixtures <dir>] [--update]',
].join('\n');

/** @param {string[]} argv the arguments after the script */
export function parityArgs(argv) {
  const { values } = flags(
    argv,
    {
      fetch: { type: 'string' },
      engine: { type: 'string' },
      fixtures: { type: 'string' },
      update: { type: 'boolean', default: false },
    },
    USAGE
  );
  if ([values.fetch, values.engine, values.fixtures].includes('')) {
    console.error(USAGE);
    process.exit(2);
  }
  return values;
}
