/**
 * tools/setup.mjs — pxsig_setup_plan: `pxsig init`'s plan for a folder, as data (design §3.11,
 * §3.12). The same plan `pxsig init --plan --json` prints for an agent (lib/init/setup-plan.mjs).
 * Read-only: answers are written only by `pxsig init … --write`, under the agent's rules.
 */
import { realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, resolve, sep } from 'node:path';
import { insidePath, relPath } from '../lib/paths.mjs';
import { setupPlan } from '../lib/init/setup-plan.mjs';

/**
 * The folder the server serves: PXSIG_WORKSPACE (or the legacy PXSIG_ROOT) when set, else the one
 * it was started in. A `dir` is read only inside it.
 */
const served = () => resolve(process.env.PXSIG_WORKSPACE ?? process.env.PXSIG_ROOT ?? '.');

/**
 * A path as a shell takes it: as is when plain, else single-quoted; one starting with `-` gets
 * `./` first, so it is never read as a flag.
 * @param {string} p
 */
const shellArg = (p) => {
  const q = p.startsWith('-') ? `./${p}` : p;
  return /^[\w./,:@+-]+$/.test(q) ? q : `'${q.replaceAll("'", `'\\''`)}'`;
};

/** What an answer shows in place of a path that leaves the served folder. */
export const OUTSIDE = '(outside the project)';

/**
 * A value of the plan with no path that leaves the served folder: an absolute path inside it is
 * shown relative to the package folder, one outside it (or a relative one whose `..` leads out)
 * as OUTSIDE. URLs, and `$workspace/` paths with no `..`, are kept as written.
 * @param {unknown} v
 * @param {{ roots: string[], dir: string }} at the served folder (as given and real) and the package folder
 * @returns {unknown}
 */
export function redact(v, at) {
  if (Array.isArray(v)) return v.map((x) => redact(x, at));
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redact(x, at)]));
  if (typeof v !== 'string' || /^[a-z][\w+.-]*:\/\//i.test(v)) return v;
  if (v.startsWith('$')) return v.split(/[\\/]/).includes('..') ? OUTSIDE : v;
  const absolute = isAbsolute(v) || /^[A-Za-z]:[\\/]/.test(v) || v.startsWith('~');
  if (!absolute && !v.split(/[\\/]/).includes('..')) return v;
  const full = resolve(at.dir, v);
  const inside = !v.startsWith('~') && at.roots.some((r) => insidePath(r, full) !== null);
  if (!inside) return OUTSIDE;
  return absolute ? relPath(at.dir, full) || '.' : v;
}

/**
 * The plan for `dir` (relative to the served folder; default the folder itself), with the folder
 * shown relative to it. Refuses a folder outside it, one that is not a folder, and the home folder
 * or one above it (its name is the user's), by its path and by its real path (a symlink does not
 * lead out); on a file system that ignores case (macOS, Windows), ignoring case.
 * @param {{ dir?: string, root?: string, home?: string, caseless?: boolean }} [opts]
 */
export function setupPlanTool({
  dir = '.',
  root = served(),
  home = homedir(),
  caseless = process.platform === 'darwin' || process.platform === 'win32',
} = {}) {
  const target = resolve(root, String(dir));
  const shown = insidePath(root, target);
  const fold = (/** @type {string} */ p) => (caseless ? p.toLowerCase() : p);
  const outside = new Error('dir must be a folder inside the one the server serves');
  const homeErr = new Error('dir is the home folder or above it: name the project folder');
  /** @param {string} t @param {string} h */
  const atOrAbove = (t, h) => fold(t) === fold(h) || fold(h).startsWith(fold(`${t}${sep}`));
  if (shown === null) throw outside;
  if (atOrAbove(target, home)) throw homeErr;
  let isDir = false;
  try {
    isDir = statSync(target).isDirectory();
  } catch {
    // missing: said below
  }
  if (!isDir) throw new Error(`no folder ${shown}`);
  /** @param {string} p */
  const real = (p) => {
    try {
      return realpathSync.native(p);
    } catch {
      return p;
    }
  };
  const [realTarget, realRoot, realHome] = [real(target), real(root), real(home)];
  if (insidePath(fold(realRoot), fold(realTarget)) === null) throw outside;
  if (atOrAbove(realTarget, realHome) || atOrAbove(realTarget, home)) throw homeErr;
  const cmd = `pxsig init${shown === '.' ? '' : ` ${shellArg(shown)}`}`;
  return {
    dir: shown,
    .../** @type {ReturnType<typeof setupPlan>} */ (
      redact(setupPlan({ dir: target }), { roots: [root, realRoot], dir: target })
    ),
    apply: {
      command: `${cmd} --set <key>=<value> --write`,
      rules:
        'Run the command from the folder the server serves. An agent may only add keys the config does not have and never answers a person-only question; init refuses either answer, and the refusal names what a person runs instead. A path that leaves the project shows as (outside the project).',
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
      "`pxsig init`'s plan for a folder, read-only: every question (key, ask, default, detected, choices, personOnly, personOnlyWhen, set, applies, action), whether a config exists, and `undecided` (keys left to a person: the breakpoint widths). The same data as `pxsig init --plan --json`. Writes nothing; nothing here applies an answer. Apply answers only with `pxsig init [dir] --set <key>=<value> --write` in a shell, under the agent's rules (only keys the config does not have). Person-only keys (personOnly, or the case in personOnlyWhen) need a person: never answer them; ask your user to run `pxsig init [dir] --set <key>=<value>` in a terminal (apply.personOnly has the exact command). Show your user the undecided keys' detected candidates and let them choose.",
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
