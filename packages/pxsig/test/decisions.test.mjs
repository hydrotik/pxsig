/**
 * decisions.test.mjs — lib/decisions.mjs: whether the store's reports/ is git-ignored, the reason
 * kept beside a decision's reference only then, reading the reasons back whatever the file holds,
 * the one-line reason, and how an undo line's route is read.
 *
 *   node --test packages/pxsig/test/decisions.test.mjs
 *
 * Needs git (skipped without it).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { route } from '../src/lib/approvals.mjs';
import { applyReasonNote, applyReasonText } from '../src/approve/plan.mjs';
import {
  decisionsFile,
  forgetIgnored,
  ignoreState,
  keepReason,
  notKept,
  readReasons,
  reasonText,
  REASON_MAX,
  reportsIgnored,
  reportsIgnoredAsync,
  reportsState,
  reportsStateAsync,
} from '../src/lib/decisions.mjs';
import { sanitizeNote } from '../src/lib/rejections.mjs';
import { tempDir } from './fixture.mjs';
import { skipUnless } from './strict.mjs';

const hasGit = spawnSync('git', ['--version']).status === 0;
const skip = skipUnless(hasGit, 'git missing');

/**
 * A workspace with a store at `.pxsig` (reports/ made); `git` makes it a repository.
 * @param {{ after: (fn: () => void) => void }} t
 * @param {{ git?: boolean, ignore?: string }} [o]
 */
function store(t, { git = true, ignore } = {}) {
  const root = tempDir('decisions', t);
  const P = {
    workspaceRoot: root,
    store: { root: join(root, '.pxsig'), reports: join(root, '.pxsig', 'reports') },
  };
  mkdirSync(P.store.reports, { recursive: true });
  if (git) spawnSync('git', ['init', '-q', root]);
  if (ignore != null) writeFileSync(join(P.store.root, '.gitignore'), ignore);
  return P;
}
/** @param {ReturnType<typeof store>} P */
const both = async (P) => [reportsIgnored(P), await reportsIgnoredAsync(P)];

test(
  'outside a repository, git is asked in the C locale, so its error is read in any language',
  { skip: process.platform === 'win32' && 'a shell script stands in for git' },
  async (t) => {
    // A stand-in git: git's "not a git repository" in English only in the C locale.
    const bin = tempDir('fake-git', t);
    writeFileSync(
      join(bin, 'git'),
      `#!/bin/sh\nif [ "$LC_ALL" = C ] && [ "$LANGUAGE" = C ]; then\n  echo 'fatal: not a git repository (or any of the parent directories): .git' >&2\nelse\n  echo 'fatal: Kein Git-Repository (oder irgendeines der Elternverzeichnisse): .git' >&2\nfi\nexit 128\n`
    );
    chmodSync(join(bin, 'git'), 0o755);
    const saved = { PATH: process.env.PATH, LANG: process.env.LANG, LC_ALL: process.env.LC_ALL };
    Object.assign(process.env, {
      PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
      LANG: 'de_DE.UTF-8',
      LC_ALL: 'de_DE.UTF-8',
    });
    t.after(() => {
      for (const [k, v] of Object.entries(saved))
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      forgetIgnored();
    });
    const P = store(t, { git: false });
    forgetIgnored();
    assert.deepEqual(reportsState(P), { ignored: true, why: null });
    forgetIgnored();
    assert.equal(await reportsIgnoredAsync(P), true);
  }
);

test(
  'a git killed before it answers: "exited without a status", sync and async; no git, or one that may not run: "did not start"',
  { skip: process.platform === 'win32' && 'a shell script stands in for git' },
  async (t) => {
    const bin = tempDir('killed-git', t);
    writeFileSync(join(bin, 'git'), '#!/bin/sh\nkill -9 $$\n');
    chmodSync(join(bin, 'git'), 0o755);
    const saved = process.env.PATH;
    t.after(() => {
      process.env.PATH = saved;
      forgetIgnored();
    });
    const P = store(t, { git: false });
    const killed = { ignored: false, why: 'git check-ignore exited without a status' };
    process.env.PATH = `${bin}${delimiter}${saved ?? ''}`;
    forgetIgnored();
    assert.deepEqual(reportsState(P), killed);
    forgetIgnored();
    assert.deepEqual(await reportsStateAsync(P), killed);
    // No git on PATH at all: it did not start.
    process.env.PATH = tempDir('no-git', t);
    const none = { ignored: false, why: 'git did not start' };
    forgetIgnored();
    assert.deepEqual(reportsState(P), none);
    forgetIgnored();
    assert.deepEqual(await reportsStateAsync(P), none);
    // A git that may not be run (EACCES): it did not start either.
    const locked = tempDir('locked-git', t);
    writeFileSync(join(locked, 'git'), '#!/bin/sh\nexit 0\n');
    chmodSync(join(locked, 'git'), 0o644);
    process.env.PATH = locked;
    forgetIgnored();
    assert.deepEqual(reportsState(P), none);
    forgetIgnored();
    assert.deepEqual(await reportsStateAsync(P), none);
  }
);

test(
  'reportsIgnored: ignored, no .gitignore, a tracked file, no repository',
  { skip },
  async (t) => {
    assert.deepEqual(await both(store(t, { ignore: 'reports/\n' })), [true, true], 'ignored');
    assert.deepEqual(await both(store(t)), [false, false], 'no .gitignore');
    assert.deepEqual(await both(store(t, { ignore: 'cache/\n' })), [false, false], 'other folders');
    const tracked = store(t, { ignore: 'reports/\n' });
    writeFileSync(decisionsFile(tracked), '');
    spawnSync('git', ['-C', tracked.workspaceRoot, 'add', '-f', decisionsFile(tracked)]);
    assert.deepEqual(await both(tracked), [false, false], 'a tracked file is never ignored');
    // Outside a repository nothing can be committed. tempDir's parents are no repository.
    assert.deepEqual(await both(store(t, { git: false })), [true, true], 'no repository');
  }
);

test('ignoreState: kept only when git says ignored, or outside any repository; a git error fails closed', (t) => {
  const outside = tempDir('decisions-outside', t);
  const inside = tempDir('decisions-inside', t);
  mkdirSync(join(inside, '.git'));
  writeFileSync(join(inside, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  mkdirSync(join(inside, 'a', 'b'), { recursive: true });
  assert.deepEqual(ignoreState(outside, 0, ''), { ignored: true, why: null });
  assert.deepEqual(ignoreState(outside, 1, ''), { ignored: false, why: null });
  const notRepo = 'fatal: not a git repository (or any of the parent directories): .git\n';
  assert.deepEqual(ignoreState(outside, 128, notRepo), { ignored: true, why: null });
  // An empty .git folder is no repository to git either.
  const empty = tempDir('decisions-empty-git', t);
  mkdirSync(join(empty, '.git'));
  assert.deepEqual(ignoreState(empty, 128, notRepo), { ignored: true, why: null });
  // "not a git repository" with a .git above (a broken gitdir): an error, not "no repository".
  assert.deepEqual(ignoreState(join(inside, 'a', 'b'), 128, notRepo), {
    ignored: false,
    why: 'git check-ignore exited 128',
  });
  assert.deepEqual(
    ignoreState(outside, 128, "fatal: detected dubious ownership in repository at '/x/y'\n"),
    {
      ignored: false,
      why: 'git does not trust the repository: dubious ownership, see git config safe.directory',
    }
  );
  assert.deepEqual(ignoreState(outside, 128, 'fatal: index file smaller than expected\n'), {
    ignored: false,
    why: 'git check-ignore exited 128',
  });
  assert.deepEqual(ignoreState(outside, null, '', true), {
    ignored: false,
    why: 'git did not start',
  });
});

test(
  'a git error in a repository keeps no reason, sync and async, and notKept says why',
  { skip },
  async (t) => {
    const P = store(t, { ignore: 'reports/\n' });
    // A broken index: git check-ignore fails (exit 128) inside a real repository.
    writeFileSync(join(P.workspaceRoot, '.git', 'index'), 'not an index');
    forgetIgnored();
    assert.deepEqual(reportsState(P), { ignored: false, why: 'git check-ignore exited 128' });
    forgetIgnored();
    assert.equal(await reportsIgnoredAsync(P), false);
    const m = notKept(P);
    assert.equal(
      m,
      'Reason not kept: git could not say whether .pxsig/reports/ is git-ignored (git check-ignore exited 128). pxsig doctor shows the fix.'
    );
    assert.equal(
      keepReason(
        P,
        { ref: 'r1', log: 'approvals', id: 'a--b', via: 'cli', reason: 'why' },
        reportsIgnored(P)
      ).kept,
      false
    );
    forgetIgnored();
  }
);

test('keepReason: written only with a reason and an ignored reports/; one line per ref', (t) => {
  const P = store(t, { git: false });
  const d = { ref: 'd_aaaaaaaaaaaaaaaa', log: /** @type {const} */ ('approvals'), id: 'a--b' };
  assert.deepEqual(keepReason(P, { ...d, via: 'cli', reason: null }, true), { kept: false });
  assert.deepEqual(keepReason(P, { ...d, via: 'cli', reason: '  \n ' }, true), { kept: false });
  assert.deepEqual(keepReason(P, { ...d, via: 'cli', reason: 'why' }, false), { kept: false });
  assert.deepEqual(readReasons(P), new Map(), 'nothing written');
  const reason = `line one\nline two\u0007 \u202eend ${'x'.repeat(600)}`;
  const r = keepReason(P, { ...d, batch: 'b1-cli', via: 'cli', reason }, true);
  assert.deepEqual(r, { kept: true });
  const [line, ...rest] = readFileSync(decisionsFile(P), 'utf8').trim().split('\n');
  assert.equal(rest.length, 0);
  const l = JSON.parse(line);
  assert.deepEqual(
    Object.keys(l).filter((k) => k !== 'agent'),
    ['at', 'ref', 'log', 'id', 'batch', 'via', 'reason', 'pxsig']
  );
  assert.equal(l.reason, reasonText(reason));
  assert.ok(l.reason.startsWith('line one line two end x'), l.reason);
  assert.equal(l.reason.length, REASON_MAX);
});

test('readReasons: a missing file, torn and broken lines, a folder in its place: never throws', (t) => {
  const P = store(t, { git: false });
  assert.deepEqual(readReasons(P), new Map());
  const ok = { ref: 'd_bbbbbbbbbbbbbbbb', reason: 'kept' };
  const lines = [JSON.stringify(ok), 'not json', '[1]', 'null', '{"ref":5,"reason":"x"}'];
  writeFileSync(decisionsFile(P), `${lines.join('\n')}\n{"ref":"d_cut","reason":"cu`);
  assert.deepEqual(readReasons(P), new Map([[ok.ref, 'kept']]));
  const dir = store(t, { git: false });
  mkdirSync(decisionsFile(dir));
  assert.deepEqual(readReasons(dir), new Map());
});

test('reasonText: one line, control and bidirectional characters as spaces, the limit', () => {
  assert.equal(reasonText('a\r\nb\tc\u2028d\u202ae  '), 'a b c d e');
  assert.equal(reasonText(42), null);
  assert.equal(reasonText(' \n '), null);
  assert.equal((reasonText('é'.repeat(700)) ?? '').length, 500);
  assert.equal(reasonText('abcdef', 3), 'abc');
  assert.equal((sanitizeNote('n'.repeat(300)) ?? '').length, 280, 'a rejection note: 280');
});

test('notKept: one line with the store-relative reports/ and no absolute path', (t) => {
  const P = store(t, { git: false });
  const m = notKept(P);
  assert.equal(
    m,
    'Reason not kept: .pxsig/reports/ is not git-ignored. pxsig doctor shows the fix.'
  );
  assert.ok(!m.includes(P.workspaceRoot) && !m.includes('\n'));
  // The caller's answer wins over the cache: a git error is never called "not git-ignored".
  assert.equal(
    notKept(P, 'Note', { ignored: false, why: 'git did not start' }),
    'Note not kept: git could not say whether .pxsig/reports/ is git-ignored (git did not start). pxsig doctor shows the fix.'
  );
});

test('route(): the undo field, and an old line whose reason ends "(dashboard)"', () => {
  /** @type {[Parameters<typeof route>[0], string][]} */
  const cases = [
    [{ via: 'undo', undo: { in: 'dashboard', from: 'snapshot' } }, 'dashboard'],
    [{ via: 'undo', undo: { in: 'terminal', from: 'git' } }, 'terminal'],
    [{ via: 'undo', reason: 'undo b1 (dashboard)' }, 'dashboard'],
    [{ via: 'undo', reason: 'undo b1 (from git)' }, 'terminal'],
    [
      { via: 'undo', undo: { in: 'terminal', from: 'snapshot' }, reason: 'x (dashboard)' },
      'terminal',
    ],
    [{ via: 'dashboard', undo: { in: 'terminal', from: 'snapshot' } }, 'dashboard'],
    [{ via: 'cli' }, 'terminal'],
  ];
  for (const [l, want] of cases) assert.equal(route(l), want, JSON.stringify(l));
});

test('approve apply: the "not kept" line only while reports/ is not git-ignored', (t) => {
  const P = store(t, { git: false });
  assert.equal(applyReasonNote(P, { ignored: true, why: null }), null);
  assert.equal(
    applyReasonNote(P, { ignored: false, why: null }),
    'Reason not kept: .pxsig/reports/ is not git-ignored. pxsig doctor shows the fix.'
  );
  assert.match(
    String(applyReasonNote(P, { ignored: false, why: 'git did not start' })),
    /^Reason not kept: git could not say whether .+ \(git did not start\)/
  );
});

test('approve apply: the Reason line names a git error, as approve plan does', () => {
  assert.equal(applyReasonText('why', { ignored: false, why: 'git did not start' }), 'why');
  assert.equal(
    applyReasonText(null, { ignored: true, why: null }),
    'none in the plan (not kept when it was made)'
  );
  assert.equal(
    applyReasonText(null, { ignored: false, why: null }),
    'not kept (reports/ is not git-ignored)'
  );
  assert.equal(
    applyReasonText(null, { ignored: false, why: 'git check-ignore exited 128' }),
    'not kept (git could not say whether reports/ is git-ignored: git check-ignore exited 128)'
  );
});
