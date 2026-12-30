#!/usr/bin/env node
/**
 * ds-fetch.mjs — `pnpm ds:fetch`: the design system the dashboard builds on, at the commit pinned in
 * design-system.json, fetched into this checkout's git-ignored target/design-system.
 *
 *   node scripts/ds-fetch.mjs [--repo <checkout>]   fetch and install it, unless it is already there
 *   node scripts/ds-fetch.mjs --pin [--repo <dir>]  print the pinned commit (checked) and nothing else
 *
 * The pin: design-system.json at the top of the checkout, `{ "commit": "<40 lower-case hex>" }`. A
 * reviewed commit bumps it (CONTRIBUTING.md, "The design system"); the build (scripts/dashboard-build.mjs)
 * and CI (.github/workflows/screens.yml, release.yml) read the same file.
 *
 * The source, first match wins: PXSIG_DS_SOURCE, else `git config pxsig.dsSource` (a clone's own
 * config, which every worktree of it shares; never committed). Either is a git URL or a local
 * checkout of the design-system monorepo. The source is never printed, in a log line, an error or
 * the stamp: in CI it is a secret URL that may hold a token, and locally a path in a home folder.
 *
 * What it does: `git init` target/design-system, `git fetch --depth 1 <source> <commit>`, a detached
 * checkout, then `pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile` there, without
 * the credential variables (installCommand). On success it writes target/design-system.stamp.json
 * (`{ "commit": … }`), so a second run with the same pin is a no-op;
 * a changed pin (or a checkout at another commit) fetches again, into a fresh folder. The folder is
 * this script's: anything changed in it is replaced on the next fetch.
 *
 * Then, when the source can be read, how far the pin is behind the design system's default branch
 * (scripts/lib/ds-behind.mjs; a local checkout's `origin/HEAD`, else its `HEAD`): a warning past MAX_BEHIND_COMMITS (20) commits or MAX_BEHIND_DAYS (14)
 * days, a notice otherwise, either naming whether the design-system files the reference adapter uses
 * changed since the pin; `::warning::` / `::notice::` in GitHub Actions. It never fails the run.
 * The build (scripts/dashboard-build.mjs) fetches without this check.
 *
 * PXSIG_DS_DIR puts the checkout elsewhere (relative to the repository); the build reads it too. CI
 * sets it to the runner's temp folder, outside anything a cache saves. On a Mac keep the checkout
 * inside the worktree (target/ is the place): with the design system under a system temp folder such
 * as /private/tmp, the dashboard's Vite build fails, because it resolves that path as a relative one.
 *
 * The source never stays on disk either: .git/FETCH_HEAD and the reflogs are removed after every
 * fetch (scripts/lib/ds-scrub.mjs), and the checkout has no remote.
 *
 * Exit: 0 in place · 1 no source, a bad pin, or a fetch or install that failed · 2 usage.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { packagesIn } from '../packages/dashboard/src/ui/adapters/hydrotik/vite.mjs';
import { behind, describe } from './lib/ds-behind.mjs';
import { flags } from './lib/flags.mjs';
import { scrubSource } from './lib/ds-scrub.mjs';

const here = fileURLToPath(new URL('..', import.meta.url));
const SHA = /^[0-9a-f]{40}$/;
export const PIN_FILE = 'design-system.json';

/** A setup problem a person fixes: its message is the whole report. */
export class DsFetchError extends Error {}

/**
 * The checkout's folder: PXSIG_DS_DIR (relative to the repository), else target/design-system.
 * @param {string} repo @param {NodeJS.ProcessEnv} [env]
 */
export const dsDir = (repo, env = process.env) =>
  env.PXSIG_DS_DIR ? resolve(repo, env.PXSIG_DS_DIR) : join(repo, 'target', 'design-system');
/** The stamp, beside the folder. @param {string} repo @param {NodeJS.ProcessEnv} [env] */
export const stampFile = (repo, env = process.env) => `${dsDir(repo, env)}.stamp.json`;

/**
 * The pinned commit, checked: 40 lower-case hex.
 * @param {string} repo
 * @returns {string}
 */
export function readPin(repo) {
  const file = join(repo, PIN_FILE);
  /** @type {unknown} */
  let commit;
  try {
    // design-system.json: `commit` is checked below.
    commit = /** @type {{ commit?: unknown }} */ (JSON.parse(readFileSync(file, 'utf8'))).commit;
  } catch (e) {
    throw new DsFetchError(
      `[ds-fetch] cannot read ${PIN_FILE}: ${/** @type {Error} */ (e).message}`
    );
  }
  if (typeof commit !== 'string' || !SHA.test(commit))
    throw new DsFetchError(
      `[ds-fetch] ${PIN_FILE}: "commit" must be the design system's full 40-character commit SHA (lower-case hex); got ${JSON.stringify(commit)}`
    );
  return commit;
}

/**
 * Where to fetch from: PXSIG_DS_SOURCE, else `git config pxsig.dsSource` in `repo`; null when
 * neither is set. The value is for git only: never print it.
 * @param {{ repo: string, env?: NodeJS.ProcessEnv }} o
 * @returns {string | null}
 */
export function dsSource({ repo, env = process.env }) {
  if (env.PXSIG_DS_SOURCE) return env.PXSIG_DS_SOURCE;
  const r = spawnSync('git', ['-C', repo, 'config', '--get', '--path', 'pxsig.dsSource'], {
    encoding: 'utf8',
    env,
  });
  const v = r.status === 0 ? r.stdout.trim() : '';
  return v || null;
}

export const NO_SOURCE = [
  '[ds-fetch] no design-system source. The dashboard in this repository builds on the hydrotik',
  'design system, fetched at the commit in design-system.json. Name where to fetch it from once per',
  'clone (every worktree of it shares the setting; it is never committed):',
  '',
  '  git config pxsig.dsSource <git URL or local checkout of the design-system monorepo>',
  '',
  'or set PXSIG_DS_SOURCE for one command. Then run `pnpm ds:fetch` (the build runs it too).',
].join('\n');

/**
 * Text with the source, and anything that looks like a URL or a host path, taken out.
 * @param {string} text
 * @param {string} source
 */
export function redact(text, source) {
  let out = text;
  /** @type {string[]} */
  const parts = [];
  try {
    const u = new URL(source);
    parts.push(u.host, u.hostname, u.username, u.password, u.pathname);
  } catch {
    // not a URL: scp-like `user@host:path`, or a folder
    const scp = /^[^@\s]+@([^:\s]+):(.+)$/.exec(source);
    if (scp) parts.push(scp[1], scp[2]);
  }
  for (const p of [source, ...parts.map((x) => decodeURIComponent(x))].filter((x) => x.length > 2))
    out = out.split(p).join('<source>');
  return out
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s'"]+/gi, '<url>')
    .replace(/[^\s'"]+@[^\s:'"]+:[^\s'"]*/g, '<url>')
    .replace(/(?:^|(?<=[\s'"]))(?:\/|[A-Za-z]:\\)[^\s'"]+/g, '<path>');
}

/**
 * Whether target/design-system is the pinned commit, installed.
 * @param {string} repo
 * @param {string} commit
 * @param {NodeJS.ProcessEnv} [env]
 */
export function isCurrent(repo, commit, env = process.env) {
  try {
    // The stamp, as `fetchDesignSystem` writes it.
    const stamp = /** @type {{ commit?: unknown }} */ (
      JSON.parse(readFileSync(stampFile(repo, env), 'utf8'))
    );
    if (stamp.commit !== commit) return false;
  } catch {
    return false;
  }
  const head = spawnSync('git', ['-C', dsDir(repo, env), 'rev-parse', 'HEAD'], {
    encoding: 'utf8',
  });
  return head.status === 0 && head.stdout.trim() === commit;
}

/**
 * Variables that carry a credential (compared in any case, as Windows does), never passed to the
 * design system's install, with every `npm_config_*auth*` and `pnpm_config_*auth*` variable (any
 * case: `_authToken`, `_auth`).
 */
export const SECRET_VARS = [
  'PXSIG_DS_SOURCE',
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'NODE_AUTH_TOKEN',
  'NPM_TOKEN',
];

/**
 * The command that installs the design system's dependencies, as its lockfile pins them. No
 * install scripts run and no `.pnpmfile.cjs` hooks load (`--ignore-scripts` alone still loads
 * those). The install's environment has no SECRET_VARS and no `npm_config_*auth*` or
 * `pnpm_config_*auth*` variables.
 * pnpm runs through Node when pnpm started us (`npm_execpath` is its script), else from PATH
 * (through a shell on Windows, where it is a `.cmd` shim).
 * @param {NodeJS.ProcessEnv} [env]
 * @param {NodeJS.Platform} [platform]
 * @returns {{ cmd: string, args: string[], env: NodeJS.ProcessEnv, shell: boolean }}
 */
export function installCommand(env = process.env, platform = process.platform) {
  const ep = env.npm_execpath ?? '';
  const viaNode = /pnpm\.c?js$/i.test(ep.split(/[\\/]/).pop() ?? '');
  const args = ['install', '--frozen-lockfile', '--ignore-scripts', '--ignore-pnpmfile'];
  const clean = { ...env };
  for (const k of Object.keys(clean))
    if (SECRET_VARS.includes(k.toUpperCase()) || /^p?npm_config_.*auth/i.test(k)) delete clean[k];
  return {
    cmd: viaNode ? process.execPath : 'pnpm',
    args: viaNode ? [ep, ...args] : args,
    env: clean,
    shell: !viaNode && platform === 'win32',
  };
}

/** @param {string} dir */
export function pnpmInstall(dir) {
  const { cmd, args, env, shell } = installCommand();
  const r = spawnSync(cmd, args, { cwd: dir, stdio: 'inherit', env, shell });
  if (r.status !== 0)
    throw new DsFetchError(
      `[ds-fetch] pnpm install in target/design-system failed (exit ${r.status ?? r.error?.message})`
    );
}

/**
 * Fetch `commit` from `source` into target/design-system (a fresh folder) and install it.
 * @param {object} o
 * @param {string} o.repo
 * @param {string} o.source
 * @param {string} o.commit
 * @param {(dir: string) => void} [o.install]  default: pnpmInstall (installCommand)
 * @param {(line: string) => void} [o.log]
 * @param {NodeJS.ProcessEnv} [o.env]  PXSIG_DS_DIR
 */
export function fetchDesignSystem({
  repo,
  source,
  commit,
  install = pnpmInstall,
  log = console.log,
  env: outer = process.env,
}) {
  const dir = dsDir(repo, outer);
  rmSync(stampFile(repo, outer), { force: true });
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  // No prompt for credentials (CI has no terminal), no pager.
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat' };
  /** @param {string} what @param {string[]} args */
  const git = (what, args) => {
    const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env });
    if (r.status !== 0) {
      const said = redact(`${r.stderr ?? ''}${r.stdout ?? ''}`.trim(), source);
      throw new DsFetchError(
        `[ds-fetch] git ${what} failed (exit ${r.status ?? r.error?.message})${said ? `:\n${said}` : ''}`
      );
    }
  };
  log(`[ds-fetch] fetching the design system at ${commit}`);
  git('init', ['init', '-q']);
  // No reflog: a log line could carry the source.
  git('config', ['config', 'core.logAllRefUpdates', 'false']);
  try {
    git('fetch', ['fetch', '-q', '--depth', '1', '--no-tags', source, commit]);
    git('checkout', ['-c', 'advice.detachedHead=false', 'checkout', '-q', '--detach', commit]);
  } finally {
    // FETCH_HEAD holds the source: never left on disk, after a failed fetch too.
    scrubSource(dir);
  }
  log('[ds-fetch] installing its dependencies');
  install(dir);
  writeFileSync(stampFile(repo, outer), `${JSON.stringify({ commit }, null, 2)}\n`);
  log(`[ds-fetch] the design-system checkout is at ${commit}`);
}

/**
 * target/design-system at the pin: nothing to do when it is there, else fetched from the source.
 * Returns the folder.
 * @param {object} o
 * @param {string} [o.repo]
 * @param {NodeJS.ProcessEnv} [o.env]
 * @param {(dir: string) => void} [o.install]
 * @param {(line: string) => void} [o.log]
 * @returns {string}
 */
export function ensureDesignSystem({
  repo = here,
  env = process.env,
  install,
  log = console.log,
} = {}) {
  const commit = readPin(repo);
  if (isCurrent(repo, commit, env)) {
    log(`[ds-fetch] the design-system checkout is at ${commit}: nothing to fetch`);
    return dsDir(repo, env);
  }
  const source = dsSource({ repo, env });
  if (!source) throw new DsFetchError(NO_SOURCE);
  fetchDesignSystem({ repo, source, commit, install, log, env });
  return dsDir(repo, env);
}

/**
 * Whether the checkout's design system is built (its `dist` declarations, which `ui.mjs types`
 * bundles). A fetch replaces the folder whenever the pin moves, so a build there is the pin's.
 * @param {string} dir
 */
export function isBuilt(dir) {
  const ds = packagesIn(dir)['@hydrotik/design-system'];
  return !!ds && existsSync(join(ds, 'dist', 'index.d.mts'));
}

/**
 * Say how far the pin is behind the default branch (scripts/lib/ds-behind.mjs). Never throws; the
 * source is never in what it says.
 * @param {object} [o]
 * @param {string} [o.repo]
 * @param {NodeJS.ProcessEnv} [o.env]
 * @param {(line: string) => void} [o.log]
 * @returns {import('./lib/ds-behind.mjs').Behind | null}
 */
export function reportBehind({ repo = here, env = process.env, log = console.log } = {}) {
  const gh = !!env.GITHUB_ACTIONS;
  const source = dsSource({ repo, env });
  if (!source) {
    log('[ds-fetch] how far the pin is behind: not checked (no source)');
    return null;
  }
  try {
    const b = behind({ dir: dsDir(repo, env), source, commit: readPin(repo) });
    const { level, text } = describe(b);
    log(gh ? `::${level}::${text}` : `[ds-fetch] ${level === 'warning' ? 'warning: ' : ''}${text}`);
    return b;
  } catch (e) {
    log(
      `[ds-fetch] how far the pin is behind: not checked (${redact(String(/** @type {Error} */ (e).message), source)})`
    );
    return null;
  }
}

const USAGE = 'usage: ds-fetch.mjs [--pin] [--repo <checkout>]';

/**
 * The command line (lib/flags.mjs): `--pin`, and the checkout `--repo` names (else this one).
 * @param {string[]} argv the arguments after the script
 */
export function fetchArgs(argv) {
  const { values } = flags(
    argv,
    { pin: { type: 'boolean', default: false }, repo: { type: 'string' } },
    USAGE
  );
  if (values.repo === '') {
    console.error(USAGE);
    process.exit(2);
  }
  return { pin: values.pin, repo: values.repo === undefined ? here : resolve(values.repo) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { pin, repo } = fetchArgs(process.argv.slice(2));
  try {
    if (pin) console.log(readPin(repo));
    else {
      const dir = ensureDesignSystem({ repo });
      if (!isBuilt(dir))
        console.log(
          `[ds-fetch] the checkout is not built: \`pnpm ui:types\` and the declaration check in \`pnpm typecheck\` need \`pnpm turbo run build --filter=@hydrotik/design-system\` in ${relative(repo, dir).split(sep).join('/')}`
        );
      reportBehind({ repo });
    }
  } catch (e) {
    // DsFetchError carries its whole report; anything else is unexpected, and may name the source.
    console.error(
      e instanceof DsFetchError
        ? e.message
        : `[ds-fetch] ${redact(String(/** @type {Error} */ (e).message), dsSource({ repo }) ?? '')}`
    );
    process.exit(1);
  }
}
