/**
 * tools/setup.mjs — pxsig_setup_plan: `pxsig init`'s plan for a folder, as data (design §3.11,
 * §3.12). The same plan `pxsig init --plan --json` prints for an agent (lib/init/setup-plan.mjs).
 * Read-only: answers are written only by `pxsig init … --write`, under the agent's rules.
 */
import { realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, normalize, relative, resolve, sep } from 'node:path';
import { insidePath, toPosix } from '../lib/paths.mjs';
import { findWorkspace } from '../lib/workspace.mjs';
import { expand } from '../lib/workspace/layers.mjs';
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

/** The questions whose settings are folders (schema/project.json): only their values are paths. */
const PATH_KEYS = new Set(['srcRoot', 'storybook.configDir', 'storybook.staticDir']);

/**
 * A stat's identity, `dev:ino`, or null when it has none: an `ino` of 0 (what a file system that
 * has no inode numbers may report) names no folder, so it never matches another (fail closed).
 * @param {{ dev: bigint, ino: bigint }} s
 */
export const identity = (s) => (s.ino === 0n ? null : `${s.dev}:${s.ino}`);

/**
 * A folder's identity (identity; null when it cannot be read or has none): the same folder however
 * its path is spelt (a symlink, a firmlink, another case).
 * @param {string} p
 */
const idOf = (p) => {
  try {
    // bigint: a Windows file index has 64 bits, more than a number holds exactly
    return identity(statSync(p, { bigint: true }));
  } catch {
    return null;
  }
};

/**
 * The real path of `p`, also when it does not exist: its nearest existing folder's real path, with
 * the rest appended.
 * @param {string} p
 */
function realOf(p) {
  /** @type {string[]} */
  const rest = [];
  let cur = resolve(p);
  for (;;) {
    try {
      return join(realpathSync.native(cur), ...rest);
    } catch {
      const up = dirname(cur);
      if (up === cur) return resolve(p);
      rest.unshift(basename(cur));
      cur = up;
    }
  }
}

/**
 * The identities of `p` and every folder above it, through its real path and as spelt.
 * @param {string} p
 */
function selfAndAbove(p) {
  const ids = new Set();
  for (const start of [resolve(p), realOf(p)])
    for (let cur = start; ; cur = dirname(cur)) {
      const id = idOf(cur);
      if (id) ids.add(id);
      if (dirname(cur) === cur) break;
    }
  return ids;
}

/**
 * Whether the folder `real` (a real path) is `root` or under it, by identity: some folder on its
 * way up is the root.
 * @param {string} real
 * @param {string | null} rootId
 */
function under(real, rootId) {
  if (!rootId) return false;
  for (let cur = real; ; cur = dirname(cur)) {
    if (idOf(cur) === rootId) return true;
    if (dirname(cur) === cur) return false;
  }
}

/**
 * A folder setting's value as the answer shows it: never the string as written. It is resolved as
 * the config resolves it (lib/workspace/layers.mjs `expand`: `$workspace/x` from the workspace
 * root, which may be above the served folder; a relative value from the package folder),
 * real-pathed where it exists, and shown as its path from the served folder when some folder on its
 * real path is the served folder by identity (dev:ino), so however either is spelt (on Windows a
 * short 8.3 name or the long one); otherwise OUTSIDE. So is a value pxsig does not show: one
 * starting with `~` or a `$` other than `$workspace/`; one whose path (after `$workspace/`) starts
 * with two slashes of either kind, or names a drive letter other than as the start of an absolute
 * Windows path on the served folder's drive, never given to the file system (a UNC lookup, or one
 * on a mapped drive, reaches the network); and a backslash form on a system that does not read one.
 * @param {unknown} v
 * @param {{ realRoot: string, realDir: string, realWs: string }} at
 * @returns {unknown}
 */
export function redactPath(v, at) {
  if (typeof v !== 'string') return v;
  if (v === '' || v.startsWith('~')) return OUTSIDE;
  if (v.startsWith('$') && !v.startsWith('$workspace/')) return OUTSIDE;
  const rest = v.startsWith('$workspace/') ? v.slice('$workspace/'.length) : v;
  // UNC-like (two slashes of either kind first) or a drive letter: never given to the file system
  const unc = (/** @type {string} */ p) => /^[\\/]{2}/.test(p);
  // on Windows, an absolute value (`C:\x`, `C:/x`) on the served folder's drive; no other drive
  const drive = sep === '\\' && rest === v ? /^([A-Za-z]):[\\/]/.exec(v) : null;
  if (drive && drive[1].toLowerCase() !== at.realRoot.slice(0, 1).toLowerCase()) return OUTSIDE;
  const tail = drive ? v.slice(2) : rest;
  if (unc(v) || unc(rest) || /(^|[\\/])[A-Za-z]:/.test(tail)) return OUTSIDE;
  if (sep === '/' && rest.includes('\\')) return OUTSIDE;
  const full = expand({ root: at.realWs }, at.realDir, v);
  if (unc(full)) return OUTSIDE;
  const real = realOf(full);
  // the served folder by identity on the way up, not by spelling: `at.realRoot` may be spelt
  // otherwise than realpath spells it (a Windows 8.3 short name, another case)
  const rootId = idOf(at.realRoot);
  for (let cur = real; rootId; cur = dirname(cur)) {
    if (idOf(cur) === rootId) return toPosix(relative(cur, real)) || '.';
    if (dirname(cur) === cur) break;
  }
  return OUTSIDE;
}

/**
 * The plan's questions with their folder settings' values redacted (redactPath): the default, the
 * value detected and the choices. Every other value is as the plan has it.
 * @param {ReturnType<typeof setupPlan>['questions']} questions
 * @param {{ realRoot: string, realDir: string, realWs: string }} at
 */
const redactQuestions = (questions, at) =>
  questions.map((q) =>
    PATH_KEYS.has(q.key)
      ? {
          ...q,
          default: redactPath(q.default, at),
          ...('detected' in q ? { detected: redactPath(q.detected, at) } : {}),
          ...(q.choices ? { choices: q.choices.map((c) => redactPath(c, at)) } : {}),
        }
      : q
  );

/**
 * The real root of the workspace a package's config resolves `$workspace/` from, as the project
 * loader finds it (lib/workspace/find.mjs): the package folder when there is none.
 * @param {string} dir
 */
function workspaceRoot(dir) {
  try {
    return realOf(findWorkspace({ cwd: dir }).root);
  } catch {
    return realOf(dir);
  }
}

/**
 * The folders a plan may be for: the served folder (`.`) and the projects its workspace lists
 * (pxsig.workspace.json, or the one project of a config at the root), each by its path from the
 * served folder and by its name. A workspace found above the served folder is not this one.
 * @param {string} root
 * @returns {{ rel: string, name: string | null, dir: string }[]}
 */
function folders(root) {
  /** @type {{ rel: string, name: string | null, dir: string }[]} */
  const out = [{ rel: '.', name: null, dir: root }];
  try {
    const ws = findWorkspace({ cwd: root, workspace: null, env: {} });
    const wsId = idOf(ws.root);
    if (!wsId || wsId !== idOf(root)) return out;
    for (const p of ws.projects) {
      const rel = insidePath(root, p.dir);
      if (rel !== null) out.push({ rel, name: p.name, dir: p.dir });
    }
  } catch {
    // no workspace: the served folder only
  }
  return out;
}

/**
 * The plan for `dir`: the served folder (default) or a project its workspace lists, by its path
 * from the served folder or its name. Anything else is refused, as are a folder whose real path is
 * not under the served folder's and the home folder or one above it, both by identity (dev:ino),
 * so no spelling of a path (a symlink, a firmlink, another case) leads out.
 * @param {{ dir?: string, root?: string, home?: string }} [opts]
 */
export function setupPlanTool({ dir = '.', root = served(), home = homedir() } = {}) {
  const norm = toPosix(normalize(String(dir) || '.'));
  // `packages/web/` is `packages/web`; `/` stays `/` (no folder of the workspace)
  const want = norm.length > 1 ? norm.replace(/\/+$/, '') : norm;
  const all = folders(root);
  const hit = all.find((f) => f.rel === want) ?? all.find((f) => f.name !== null && f.name === dir);
  if (!hit)
    throw new Error(
      `dir must be the folder the server serves (.) or a project its workspace lists: ${all.map((f) => f.name ?? f.rel).join(', ')}`
    );
  const realRoot = realOf(root);
  const realDir = realOf(hit.dir);
  const id = idOf(realDir);
  if (!id || !statSync(realDir).isDirectory()) throw new Error(`no folder ${hit.rel}`);
  if (!under(realDir, idOf(realRoot)))
    throw new Error('dir must be a folder inside the one the server serves');
  if (selfAndAbove(home).has(id))
    throw new Error('dir is the home folder or above it: name the project folder');
  const shown = hit.rel;
  const cmd = `pxsig init${shown === '.' ? '' : ` ${shellArg(shown)}`}`;
  const plan = setupPlan({ dir: hit.dir });
  return {
    dir: shown,
    ...plan,
    questions: redactQuestions(plan.questions, {
      realRoot,
      realDir,
      realWs: workspaceRoot(hit.dir),
    }),
    apply: {
      command: `${cmd} --set <key>=<value> --write`,
      rules:
        'Run the command from the folder the server serves. An agent may only add keys the config does not have and never answers a person-only question; init refuses either answer, and the refusal names what a person runs instead. Folder settings are shown as their path from the folder the server serves, or as (outside the project).',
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
            'The folder the server serves (`.`, the default) or a project its workspace lists, by its path from that folder or its name. Anything else is refused.',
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
