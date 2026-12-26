// check-file-size.mjs's measure and report, in process: which files count, which are over the
// limit, and what it prints. It only reports; nothing here can fail a commit or a CI run.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  counted,
  EXEMPT,
  gitFailure,
  LIMIT,
  oversized,
  report,
  tokensOf,
} from './check-file-size.mjs';

test('counted: source and test files by extension, not built, vendored or exempt files', () => {
  for (const p of ['src/a.mjs', 'b.ts', 'c/d.tsx', 'crates/x/src/main.rs', 'e.test.mjs', 'f.cjs'])
    assert.ok(counted(p), p);
  for (const p of [
    'README.md',
    'a.json',
    'pnpm-lock.yaml',
    'node_modules/x/index.js',
    'packages/dashboard/dist/app.js',
    'target/debug/build.rs',
    '.pxsig/x.mjs',
    ...Object.keys(EXEMPT),
  ])
    assert.ok(!counted(p), p);
});

test('tokens are bytes / 4, rounded up; a file at the limit is not over it', () => {
  assert.equal(tokensOf(LIMIT * 4), LIMIT);
  assert.equal(tokensOf(LIMIT * 4 + 1), LIMIT + 1);
  assert.deepEqual(
    oversized([
      { path: 'at.mjs', bytes: LIMIT * 4 },
      { path: 'over.mjs', bytes: LIMIT * 4 + 1 },
      { path: 'big.ts', bytes: 40_000 },
      { path: 'notes.md', bytes: 99_999 },
    ]),
    [
      { path: 'big.ts', tokens: 10_000 },
      { path: 'over.mjs', tokens: 5_001 },
    ]
  );
});

test('the report lists each file, then a summary; under GitHub Actions as warning annotations', () => {
  const over = [{ path: 'src/big.ts', tokens: 7_419 }];
  assert.deepEqual(report(over, 12), [
    '[file-size] src/big.ts: 7,419 tokens (bytes / 4), over 5,000',
    '[file-size] 12 tracked source file(s), 1 over 5,000 tokens (advisory)',
  ]);
  assert.deepEqual(report(over, 12, { actions: true }), [
    '::warning file=src/big.ts,title=Large file::7,419 tokens (bytes / 4), over 5,000',
    '[file-size] 12 tracked source file(s), 1 over 5,000 tokens (advisory)',
  ]);
  assert.deepEqual(report([], 3), [
    '[file-size] 3 tracked source file(s), 0 over 5,000 tokens (advisory)',
  ]);
});

test('a failed git call: git missing is told from a folder outside a repository', () => {
  assert.equal(
    gitFailure(Object.assign(new Error('spawnSync git ENOENT'), { code: 'ENOENT' })),
    '[file-size] git is not installed or not on PATH'
  );
  assert.equal(
    gitFailure(
      Object.assign(new Error('Command failed'), { stderr: 'fatal: not a git repository\n' })
    ),
    '[file-size] not inside a git repository (git: fatal: not a git repository)'
  );
});
