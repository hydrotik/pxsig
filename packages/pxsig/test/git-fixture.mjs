/**
 * git-fixture.mjs — the fixture as a git repository, for the tests of the approval trail in git
 * (approve verify, snapshots, enforcement): a commit author whose name nothing may print, git that
 * must succeed, and the repository itself.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { record } from '../src/lib/approvals.mjs';
import { openProject } from '../src/lib/workspace.mjs';
import { fixture, rustBin } from './fixture.mjs';

/** A person's name and email on every commit `must` makes: nothing pxsig prints may contain them. */
export const AUTHOR = {
  GIT_AUTHOR_NAME: 'Secret Person',
  GIT_AUTHOR_EMAIL: 'secret@example.com',
  GIT_COMMITTER_NAME: 'Secret Person',
  GIT_COMMITTER_EMAIL: 'secret@example.com',
};
/**
 * git in `cwd` as AUTHOR, which must succeed; its output, trimmed.
 * @param {string} cwd
 * @param {...string} args
 */
export const must = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...AUTHOR } });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return (r.stdout ?? '').trim();
};

/**
 * The fixture, with signatures, as a git repository on `main`, committed as `base`: every entry
 * logged as a first baseline unless `log` is false, and `enforcement` in its config when given.
 * @param {{ log?: boolean, enforcement?: Record<string, unknown> }} [opts]
 */
export function gitFixture({ log = true, enforcement } = {}) {
  const f = fixture({ withSigs: true });
  rmSync(join(f.repo, '.git'), { recursive: true, force: true });
  must(f.repo, 'init', '-q', '-b', 'main');
  must(f.repo, 'config', 'commit.gpgsign', 'false');
  must(f.repo, 'config', 'core.autocrlf', 'false');
  if (enforcement) {
    const p = join(f.repo, 'pxsig.config.json');
    writeFileSync(
      p,
      JSON.stringify({ ...JSON.parse(readFileSync(p, 'utf8')), enforcement }, null, 2)
    );
  }
  const P = openProject({ cwd: f.repo, env: { PXSIG_BIN: rustBin } });
  if (log)
    for (const e of f.manifest.stories)
      record(P, e, { batch: 'b0-cli', via: 'cli', reason: 'first baselines', before: null });
  must(f.repo, 'add', '-A');
  must(f.repo, 'commit', '-q', '-m', 'base');
  return { ...f, P };
}
