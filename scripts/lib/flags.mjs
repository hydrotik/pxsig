/**
 * flags.mjs — a script's command line, read with node:util `parseArgs` in strict mode. An unknown
 * flag, a flag given without its value (`--out` last, or `--out --keep`) or a value given to a
 * boolean flag is a usage error: the message and the script's usage on stderr, exit 2. So is a
 * positional argument, unless `positionals` is set.
 *
 * Zero dependencies.
 */
import { parseArgs } from 'node:util';

/** @import { ParseArgsOptionsConfig } from 'node:util' */

/**
 * @template {ParseArgsOptionsConfig} T
 * @param {string[]} args
 * @param {T} options
 * @param {string} usage printed after the message
 * @param {{ positionals?: boolean }} [opts]
 */
export function flags(args, options, usage, { positionals = false } = {}) {
  try {
    return parseArgs({ args, options, strict: true, allowPositionals: positionals });
  } catch (e) {
    console.error(`${/** @type {Error} */ (e).message}\n${usage}`);
    process.exit(2);
  }
}
