/**
 * gate-noise-flags.mjs — tools/gate-noise.mjs's command line: `render` or `compare`, then that
 * command's flags, read with scripts/lib/flags.mjs (a flag without its value, `--out --runs 2`
 * among them, a flag given an empty value or an unknown flag is a usage error, exit 2).
 */
import { flags } from '../../scripts/lib/flags.mjs';

export const USAGE = [
  'usage: node tools/gate-noise.mjs render --label <a-z0-9-> --out <dir> [--runs 2] [--suites example,dashboard] [--build <dashboard>]',
  '       node tools/gate-noise.mjs compare --from <dir> [--json <file>] [--summary <file>]',
].join('\n');

/** @type {Record<'render' | 'compare', import('node:util').ParseArgsOptionsConfig>} */
const COMMANDS = {
  render: {
    label: { type: 'string' },
    out: { type: 'string' },
    runs: { type: 'string' },
    suites: { type: 'string' },
    build: { type: 'string' },
  },
  compare: { from: { type: 'string' }, json: { type: 'string' }, summary: { type: 'string' } },
};

/**
 * @param {string[]} argv the arguments after the script
 * @returns {{ cmd: 'render' | 'compare', flags: Record<string, string | undefined> }}
 */
export function noiseArgs(argv) {
  const [cmd, ...rest] = argv;
  if (cmd !== 'render' && cmd !== 'compare') {
    console.error(USAGE);
    process.exit(2);
  }
  const { values } = flags(rest, COMMANDS[cmd], USAGE);
  if (Object.values(values).includes('')) {
    console.error(USAGE);
    process.exit(2);
  }
  return { cmd, flags: /** @type {Record<string, string | undefined>} */ (values) };
}
