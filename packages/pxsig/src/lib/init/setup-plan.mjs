/**
 * init/setup-plan.mjs — what `pxsig init` reads before it asks: the folder's config, what was
 * detected there, and the questions with their defaults. `pxsig init` (cli/init.mjs) asks from it;
 * `pxsig init --plan --json` and the MCP's `pxsig_setup_plan` (tools/setup.mjs) return `setupPlan`.
 * Reads files and writes nothing.
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { CONFIG_FILE } from '../workspace.mjs';
import { readJsonFile } from '../workspace/core.mjs';
import { detectSetup } from './detect.mjs';
import { plan } from './questions.mjs';
import { unreadKeys } from './session.mjs';
/** @import { Config, Input } from './questions.mjs' */

/** schema/project.json: the settings this version of pxsig reads */
const SCHEMA = /** @type {Config} */ (
  JSON.parse(readFileSync(new URL('../../../schema/project.json', import.meta.url), 'utf8'))
);

/**
 * The folder's config: `exists` when it has one; `config` the object it holds, `{}` when it has
 * none, and null when it does not parse as an object (init leaves such a file alone).
 * @param {string} dir
 * @returns {{ exists: boolean, config: Config | null }}
 */
export function readSetup(dir) {
  const file = join(dir, CONFIG_FILE);
  if (!existsSync(file)) return { exists: false, config: {} };
  try {
    const c = readJsonFile(file);
    return {
      exists: true,
      config: c && typeof c === 'object' && !Array.isArray(c) ? /** @type {Config} */ (c) : null,
    };
  } catch {
    return { exists: true, config: null };
  }
}

/**
 * What the question model takes for a folder: its config, its name, what was detected, the keys
 * the schema does not have yet (not asked), and with `decided` false the keys left to a person
 * (the breakpoint widths, R12: a run nobody is asked in, without `--yes`, does not take them).
 * @param {{ dir: string, config: Config | null, decided: boolean }} opts
 * @returns {Input & { config: Config, detected: NonNullable<Input['detected']> }}
 */
export function setupInput({ dir, config, decided }) {
  return {
    config: config ?? {},
    dirName: basename(dir),
    detected: detectSetup({ dir, config: config ?? {} }),
    skip: unreadKeys(SCHEMA),
    ...(decided ? {} : { undecided: ['capture.widths'] }),
  };
}

/**
 * The plan an agent reads: whether the folder has a config, the keys left to a person, and every
 * question (key, ask, default, detected, choices, personOnly, personOnlyWhen, set, applies,
 * action). Nobody is asked and there is no `--yes`, so the agent's rules apply: `undecided` holds
 * the widths. `answers` (key → answer) shows the plan as those answers would leave it.
 * @param {{ dir: string, answers?: Record<string, unknown> }} opts
 */
export function setupPlan({ dir, answers = {} }) {
  const { exists, config } = readSetup(dir);
  const input = setupInput({ dir, config, decided: false });
  return { existing: exists, undecided: input.undecided ?? [], ...plan({ ...input, answers }) };
}
