// check-file-size.mjs's measure and report, in process: which files count, what is measured in
// them, which are over their limit, and what it prints. It only reports; nothing here can fail a
// commit or a CI run.
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  counted,
  EXCEPTIONS,
  gitFailure,
  jsCommentBytes,
  LIMIT,
  loadParse,
  measure,
  oversized,
  report,
  rustCommentBytes,
  tokensOf,
  toReview,
} from './check-file-size.mjs';

const loaded = await loadParse(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
assert.ok(loaded, "Vite's parseSync loads from the dashboard package");
const parse = loaded;

/** @param {string[]} parts */
const bytes = (...parts) => Buffer.byteLength(parts.join(''), 'utf8');

test('counted: source and test files by extension, not built, vendored or excepted files', () => {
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
    ...Object.keys(EXCEPTIONS),
  ])
    assert.ok(!counted(p), p);
});

test('every exception has a reason, who approved it and a date', () => {
  for (const [p, e] of Object.entries(EXCEPTIONS)) {
    assert.ok(e.reason.length > 20, p);
    assert.ok(e.approved, p);
    assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/, p);
    if (e.review !== undefined) assert.match(e.review, /^\d{4}-\d{2}-\d{2}$/, p);
  }
});

test('JS and TS: prose comments are removed; JSDoc type lines and directives are kept', () => {
  const code = [
    '#!/usr/bin/env node',
    '// prose',
    'const a = 1; /* note */',
    '/**',
    ' * Adds.',
    ' * @param {number} x',
    ' * @returns {number}',
    ' */',
    'function f(x) { return x; }',
    '/** @type {number} */',
    'const n = 2;',
    '/** Only prose, {@link f}. */',
    '// @ts-expect-error',
    'const b = /* @__PURE__ */ g();',
    '// oxlint-disable-next-line no-x -- why',
    "const s = '// a string, not a comment';",
    '',
  ].join('\n');
  assert.equal(
    jsCommentBytes(code, 'a.mjs', parse),
    bytes('// prose', '/* note */', '/**\n * Adds.\n', '/** Only prose, {@link f}. */')
  );
  const ts = 'type T = number;\n// why T\nexport const t: T = 1; // eslint-disable-line\n';
  assert.equal(jsCommentBytes(ts, 'a.ts', parse), bytes('// why T'));
});

test('a comment with non-ASCII text is counted in UTF-8 bytes, wherever it is', () => {
  const code = "// é — ü\nconst s = 'ñ'; // ok ✓\n";
  assert.equal(jsCommentBytes(code, 'a.mjs', parse), 12 + 9);
  const blob = Buffer.from(code);
  assert.deepEqual(measure('a.mjs', blob, parse), {
    path: 'a.mjs',
    tokens: tokensOf(blob.length - 21),
    raw: tokensOf(blob.length),
    parsed: true,
  });
});

test('a JS file that does not parse, or no parser, is measured as bytes / 4', () => {
  const blob = Buffer.from('let = = ; // a comment that still counts\n');
  const raw = tokensOf(blob.length);
  assert.equal(jsCommentBytes(blob.toString(), 'a.mjs', parse), null);
  assert.deepEqual(measure('a.mjs', blob, parse), {
    path: 'a.mjs',
    tokens: raw,
    raw,
    parsed: false,
  });
  assert.equal(measure('b.mjs', Buffer.from('// c\nx;\n'), null).parsed, false);
});

test('no parser where Vite cannot be loaded: loadParse gives null', async () => {
  assert.equal(await loadParse(path.join(tmpdir(), 'no-such-checkout')), null);
});

test('Rust: comments are removed; strings, raw strings and char literals are code', () => {
  assert.equal(rustCommentBytes('let s = "// not a comment"; // yes\n'), bytes('// yes'));
  assert.equal(rustCommentBytes('let s = "esc \\" // still"; // c\n'), 4);
  assert.equal(rustCommentBytes('let r = r##"a "# // x"##; // c\n'), 4);
  assert.equal(rustCommentBytes('let r = r"/* x"; let b = br"//"; let c = b"//"; // c\n'), 4);
  assert.equal(rustCommentBytes('let r#type = 1; // c\n'), 4);
  assert.equal(
    rustCommentBytes(
      "fn f<'a>(x: &'a str) -> &'static str { let q = '\"'; let e = '\\''; let u = '\\u{1F600}'; let w = '😀'; let s = '/'; x } // c\n"
    ),
    4
  );
  assert.equal(rustCommentBytes("'outer: loop { break 'outer; } // c\n"), 4);
  assert.equal(
    rustCommentBytes('/* a /* b */ c */ x /* d */\n'),
    bytes('/* a /* b */ c */', '/* d */')
  );
  assert.equal(
    rustCommentBytes('/// doc é\n//! inner\nfn x() {}\n/** outer */\n'),
    bytes('/// doc é', '//! inner', '/** outer */')
  );
  const blob = Buffer.from('fn main() {} // c\n');
  assert.deepEqual(measure('m.rs', blob, null), {
    path: 'm.rs',
    tokens: tokensOf(blob.length - 4),
    raw: tokensOf(blob.length),
    parsed: true,
  });
});

/** @param {string} p @param {number} tokens */
const file = (p, tokens) => ({ path: p, tokens, raw: tokens + 100, parsed: true });

test('tokens are bytes / 4, rounded up; a file at the limit is not over it', () => {
  assert.equal(tokensOf(LIMIT * 4), LIMIT);
  assert.equal(tokensOf(LIMIT * 4 + 1), LIMIT + 1);
  assert.deepEqual(
    oversized([file('at.mjs', LIMIT), file('over.mjs', LIMIT + 1), file('big.ts', 10_000)], {}),
    [file('big.ts', 10_000), file('over.mjs', LIMIT + 1)]
  );
});

test('exceptions: not counted without a ceiling, reported past a ceiling, a review due', () => {
  const base = { reason: 'a reason for the test', approved: 'maintainer', date: '2026-01-01' };
  const exceptions = {
    'gen.ts': { ...base, approved: 'generated' },
    'under.mjs': { ...base, ceiling: 8_000 },
    'over.mjs': { ...base, ceiling: 6_000, review: '2026-12-29' },
    'today.mjs': { ...base, ceiling: 6_000, review: '2026-12-30' },
  };
  assert.ok(!counted('gen.ts', exceptions));
  assert.ok(counted('under.mjs', exceptions));
  assert.deepEqual(
    oversized(
      [
        file('gen.ts', 90_000),
        file('under.mjs', 8_000),
        file('over.mjs', 6_001),
        file('plain.mjs', 5_001),
      ],
      exceptions
    ),
    [{ ...file('over.mjs', 6_001), ceiling: 6_000 }, file('plain.mjs', 5_001)]
  );
  assert.deepEqual(toReview('2026-12-30', exceptions), [
    { path: 'over.mjs', review: '2026-12-29' },
  ]);
});

test('the report lists each file, the reviews due, then a summary; under Actions as warnings', () => {
  const over = [
    { path: 'src/big.ts', tokens: 7_419, raw: 9_001, parsed: true },
    { path: 'src/odd.mjs', tokens: 6_000, raw: 6_000, parsed: false },
    { path: 'src/kept.mjs', tokens: 8_200, raw: 9_000, parsed: true, ceiling: 8_000 },
  ];
  const review = [{ path: 'src/kept.mjs', review: '2026-12-01' }];
  assert.deepEqual(report(over, 12, { review, unparsed: 1 }), [
    '[file-size] src/big.ts: 7,419 tokens without prose comments (9,001 as bytes / 4), over 5,000',
    '[file-size] src/odd.mjs: 6,000 tokens as bytes / 4 (it did not parse), over 5,000',
    '[file-size] src/kept.mjs: 8,200 tokens without prose comments (9,000 as bytes / 4), over its approved ceiling 8,000',
    '[file-size] src/kept.mjs: its exception was due for review on 2026-12-01; revisit it',
    '[file-size] 12 tracked source file(s), 3 over 5,000 tokens without prose comments or over an approved ceiling; 1 measured as bytes / 4 (advisory)',
  ]);
  assert.deepEqual(report(over.slice(0, 1), 12, { actions: true }), [
    '::warning file=src/big.ts,title=Large file::7,419 tokens without prose comments (9,001 as bytes / 4), over 5,000',
    '[file-size] 12 tracked source file(s), 1 over 5,000 tokens without prose comments or over an approved ceiling (advisory)',
  ]);
  assert.deepEqual(report([], 3), [
    '[file-size] 3 tracked source file(s), 0 over 5,000 tokens without prose comments or over an approved ceiling (advisory)',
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
