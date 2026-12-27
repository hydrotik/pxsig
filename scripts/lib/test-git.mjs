// test-git.mjs — what the ds-* script tests share: a git environment with no machine's own settings,
// throwaway folders, git that must succeed, and the throwaway design-system repositories.
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * No global or system git config (a pxsig.dsSource there included), a fixed author, and none of
 * the variables ds-fetch.mjs reads (PXSIG_DS_SOURCE, PXSIG_DS_DIR, GITHUB_ACTIONS): a test sets the
 * ones it needs.
 */
export const ENV = {
  ...process.env,
  PXSIG_DS_SOURCE: '',
  PXSIG_DS_DIR: '',
  GITHUB_ACTIONS: '',
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

/**
 * A new folder, removed after `t`.
 * @param {import('node:test').TestContext} t
 * @param {string} name a word in the folder's name
 */
export const tmp = (t, name) => {
  const dir = mkdtempSync(join(tmpdir(), `pxsig-ds-${name}-`));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

/**
 * `git -C dir …args` with `env`, which must succeed; its output, trimmed.
 * @param {string} dir
 * @param {string[]} args
 * @param {NodeJS.ProcessEnv} [env]
 */
export const gitIn = (dir, args, env = ENV) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

/**
 * `git -C dir …args` with ENV, which must succeed; its output, trimmed.
 * @param {string} dir
 * @param {...string} args
 */
export const git = (dir, ...args) => gitIn(dir, args);

/**
 * A design-system repository at `dir` (made if missing) with two commits of README.md, `one`
 * then `two`; their SHAs.
 * @param {string} dir
 */
export const twoCommits = (dir) => {
  mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  writeFileSync(join(dir, 'README.md'), 'one\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'one');
  const one = git(dir, 'rev-parse', 'HEAD');
  writeFileSync(join(dir, 'README.md'), 'two\n');
  git(dir, 'commit', '-q', '-am', 'two');
  return { one, two: git(dir, 'rev-parse', 'HEAD') };
};

/**
 * A checkout with design-system.json pinning `commit`, as a git repository of its own.
 * @param {import('node:test').TestContext} t
 * @param {string} [commit]
 */
export const checkout = (t, commit = 'a'.repeat(40)) => {
  const dir = tmp(t, 'repo');
  git(dir, 'init', '-q');
  writeFileSync(join(dir, 'design-system.json'), JSON.stringify({ commit }));
  return dir;
};
