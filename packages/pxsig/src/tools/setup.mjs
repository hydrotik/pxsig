/**
 * tools/setup.mjs — pxsig_setup_plan: `pxsig init`'s plan for a folder, as data (design §3.11,
 * §3.12). The same plan `pxsig init --plan --json` prints for an agent (lib/init/setup-plan.mjs).
 * Read-only: answers are written only by `pxsig init … --write`, under the agent's rules.
 */
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, sep } from 'node:path';
import { insidePath } from '../lib/paths.mjs';
import { setupPlan } from '../lib/init/setup-plan.mjs';

/**
 * The folder the server serves: PXSIG_WORKSPACE (or the legacy PXSIG_ROOT) when set, else the one
 * it was started in. A `dir` is read only inside it.
 */
const served = () => resolve(process.env.PXSIG_WORKSPACE ?? process.env.PXSIG_ROOT ?? '.');

/**
 * A path as a shell takes it: as is when plain, else single-quoted.
 * @param {string} p
 */
const shellArg = (p) => (/^[\w./,:@+-]+$/.test(p) ? p : `'${p.replaceAll("'", `'\\''`)}'`);

/**
 * The plan for `dir` (relative to the served folder; default the folder itself), with the folder
 * shown relative to it. Refuses a folder outside it, one that is not a folder, and the home folder
 * or one above it (its name is the user's).
 * @param {{ dir?: string, root?: string, home?: string }} [opts]
 */
export function setupPlanTool({ dir = '.', root = served(), home = homedir() } = {}) {
  const target = resolve(root, String(dir));
  const shown = insidePath(root, target);
  if (shown === null)
    throw new Error(`dir must be a folder inside the one the server serves (got ${dir})`);
  if (target === home || home.startsWith(`${target}${sep}`))
    throw new Error('dir is the home folder or above it: name the project folder');
  let isDir = false;
  try {
    isDir = statSync(target).isDirectory();
  } catch {
    // missing: said below
  }
  if (!isDir) throw new Error(`no folder ${shown}`);
  const cmd = `pxsig init${shown === '.' ? '' : ` ${shellArg(shown)}`}`;
  return {
    dir: shown,
    ...setupPlan({ dir: target }),
    apply: {
      command: `${cmd} --set <key>=<value> --write`,
      rules:
        'An agent may only add keys the config does not have and never answers a person-only question; init refuses either answer, and the refusal names what a person runs instead.',
      personOnly: `A question with personOnly true (or the case in personOnlyWhen) needs a person: ask your user to run \`${cmd} --set <key>=<value>\` in a terminal.`,
      undecided:
        'The keys in undecided (the breakpoint widths) are left to a person: show them the detected candidates and ask.',
    },
  };
}

// A const array: the tool keeps its literal name (types/t6.d.ts).
export const setupTools = /** @type {const} */ ([
  {
    name: 'pxsig_setup_plan',
    description:
      "`pxsig init`'s plan for a folder, read-only: every question (key, ask, default, detected, choices, personOnly, personOnlyWhen, set, applies, action), whether a config exists, and `undecided` (keys left to a person: the breakpoint widths). The same data as `pxsig init --plan --json`. Writes nothing; nothing here applies an answer. Apply answers only with `pxsig init [dir] --set <key>=<value> --write` in a shell, under the agent's rules (only keys the config does not have). Person-only keys (personOnly, or the case in personOnlyWhen) need a person: never answer them; ask your user to run `pxsig init --set <key>=<value>` in a terminal. Show your user the undecided keys' detected candidates and let them choose.",
    inputSchema: {
      type: 'object',
      properties: {
        dir: {
          type: 'string',
          description:
            'The package folder, relative to the folder the server serves (default: that folder). A folder outside it is refused.',
        },
      },
      additionalProperties: false,
    },
    /** @param {{ dir?: string }} [args] */
    run({ dir } = {}) {
      return Promise.resolve(setupPlanTool(dir === undefined ? {} : { dir }));
    },
  },
]);
