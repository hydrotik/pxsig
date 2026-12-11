/**
 * docs-claims-paths.test.mjs — the repository paths the public pages name exist. A path is an
 * inline code span with no space that starts with one of the repository's folders (`packages/`,
 * `scripts/`, `docs/`, `schema/`, `.github/`, `crates/`, …), or a file with a known extension
 * under a package's folder name (`dashboard/src/ui/contract.ts`, from packages/). It exists when
 * git tracks it (a file, or a folder holding one) from the repository root or from a package's
 * folder (docs/package.md describes the package: `schema/project.json`, and there also `src/`,
 * `bin/`, `test/`), or, as written, it is in a build folder the root .gitignore leaves out
 * (BUILD_FOLDERS: `dist/`, `target/`, `packages/cli-*`, `packages/pxsig/dashboard/` and `docs/`):
 * a page may name what a build writes. Another ignored folder (`report/`, `.cache/`, a store) is
 * not build output. The .gitignore's folder patterns are read in order, a `!` pattern taking a
 * folder back in, so a path in a committed store is checked. Tracked, not on disk: a build's copy (packages/pxsig/docs/) does not make a path exist.
 *
 * `<placeholder>` segments and globs (`*`, `{a,b}`) stop the path: what comes before must exist.
 * A `#anchor` or `:line` is not part of it. Fenced blocks are commands and examples, not read.
 *
 *   node --test packages/pxsig/test/docs-claims-paths.test.mjs
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { assertClean, codeOf, publicDocs, read, repo } from './docs-claims.mjs';
/** @import { Exception, Problem } from './docs-claims.mjs' */

/** Paths a page names on purpose that are not this repository's, each with why. @type {Exception[]} */
const EXCEPTIONS = [
  ...['CONTRIBUTING.md', 'docs/codeowners.md', 'docs/ui/build-adapter.md'].map((file) => ({
    file,
    text: 'packages/ui',
    why: "the neutral example name of a consumer's design-system package (CONTRIBUTING.md asks for it)",
  })),
  {
    file: 'docs/codeowners.md',
    text: 'packages/forms',
    why: "a consumer monorepo's package in the example",
  },
  {
    file: 'docs/agents.md',
    text: 'packages/core/src/tool/plugin/shell.ts',
    why: "a file in opencode's repository, linked on the same line",
  },
  ...[
    ['docs/agents.md', '.github/copilot-instructions.md'],
    ['docs/cli.md', '.github/copilot-instructions.md'],
    ['docs/agents.md', '.github/mcp.json'],
    ['docs/mcp.md', '.github/mcp.json'],
  ].map(([file, text]) => ({
    file,
    text,
    why: "a file `pxsig setup` writes in the consumer's repository",
  })),
  {
    file: 'docs/ui/catalog/README.md',
    text: 'docs/llm/catalog.json',
    why: "the source file in the design system's repository the catalog is copied from",
  },
  ...[
    ['docs/architecture.md', 'hydrotik.json'],
    ['docs/package.md', 'hydrotik.json'],
    ['docs/ui/catalog/README.md', 'hydrotik.json'],
    ['docs/ui/catalog/README.md', 'hydrotik.schema.json'],
    ['docs/ui/catalog/README.md', 'hydrotik.source.json'],
  ].map(([file, f]) => ({
    file,
    text: `pxsig/ui/catalog/${f}`,
    why: 'an npm export specifier of the pxsig package (package.json `exports`), not a path',
  })),
];

const ROOTS =
  /^(?:packages|scripts|docs|schema|\.github|crates|examples|changelog\.d|tools|types|docker|patches)\//;
const PACKAGES = readdirSync(join(repo, 'packages'));
const EXT = /\.(?:mjs|cjs|js|ts|tsx|mts|d\.ts|rs|json|md|ya?ml|toml|sh)$/;
/** The package's own folders docs/package.md names from the package root. */
const PACKAGE_ROOTS = /^(?:src|bin|test)\//;
/** The root .gitignore's lines for the folders a build writes: the only ignored paths a page may name. */
const BUILD_FOLDERS = [
  '/target/',
  'dist/',
  'packages/cli-*/',
  'packages/pxsig/dashboard/',
  'packages/pxsig/docs/',
];

/**
 * The root .gitignore's build-folder patterns and its `!` folder patterns, in order: each a test on a folder's repository-relative
 * path (with its trailing `/`), and whether it takes the folder back in (`!`).
 * @param {string} [text]
 * @returns {{ re: RegExp, keep: boolean }[]}
 */
function folderPatterns(text = read(repo, '.gitignore')) {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => (l.startsWith('!') ? l.endsWith('/') : BUILD_FOLDERS.includes(l)))
    .map((l) => {
      const keep = l.startsWith('!');
      const pat = l.slice(keep ? 1 : 0, -1);
      const re = pat
        .replace(/^\//, '')
        .replace(/[.+^$()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '[^/]*');
      // A pattern with a slash is anchored at the root; one without matches any folder's name.
      return { re: new RegExp(pat.includes('/') ? `^${re}/$` : `(?:^|/)${re}/$`), keep };
    });
}

/**
 * Whether a path is in a folder git ignores: some folder above it (or it) is matched last by a
 * pattern that is not `!`. Git cannot take a path back in below an ignored folder, so the first
 * ignored folder decides.
 * @param {string} p
 * @param {{ re: RegExp, keep: boolean }[]} patterns
 */
export function inIgnoredFolder(p, patterns) {
  const parts = p.split('/');
  for (let i = 1; i <= parts.length; i++) {
    const dir = `${parts.slice(0, i).join('/')}/`;
    const last = patterns.findLast((x) => x.re.test(dir));
    if (last && !last.keep) return true;
  }
  return false;
}

/**
 * What git tracks: every file and every folder above one, repository-relative.
 * test-layer: process — a path exists when git tracks it, and only git reads its index (any index
 * version, a split or sparse index); the disk cannot tell, since a build copy (packages/pxsig/docs/)
 * holds the same paths untracked.
 */
function tracked() {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  const out = new Set(files);
  for (const f of files)
    for (let i = f.indexOf('/'); i > 0; i = f.indexOf('/', i + 1)) out.add(f.slice(0, i));
  return out;
}

/**
 * The paths on the pages that git does not track and that are not in an ignored folder.
 * @param {{ file: string, md: string }[]} docs
 * @param {{ tracked?: Set<string>, gitignore?: string }} [o]
 * @returns {Problem[]}
 */
export function pathProblems(docs, o = {}) {
  const have = o.tracked ?? tracked();
  const patterns = folderPatterns(o.gitignore);
  const bases = ['', ...PACKAGES.map((p) => `packages/${p}/`), 'packages/'];
  /** @param {string} p */
  const found = (p) => bases.some((b) => have.has(b + p)) || inIgnoredFolder(p, patterns);
  /** @type {Problem[]} */
  const out = [];
  for (const { file, md } of docs)
    for (const { code, line, block } of codeOf(md)) {
      const p = block ? null : pathOf(code, file === 'docs/package.md');
      if (p && !found(p)) out.push({ file, line, text: p, what: 'no such file or folder' });
    }
  return out;
}

/**
 * The path a code span names, cut at a placeholder or glob, or null when it names none.
 * @param {string} code
 * @param {boolean} [packagePage] docs/package.md, which also names `src/`, `bin/`, `test/`
 */
export function pathOf(code, packagePage = false) {
  if (/\s/.test(code) || /^[a-z]+:\/\//.test(code)) return null;
  const p = code.replace(/[#:].*$/, '');
  const pkgRelative = PACKAGES.includes(p.split('/')[0]) && p.includes('/') && EXT.test(p);
  if (!ROOTS.test(p) && !pkgRelative && !(packagePage && PACKAGE_ROOTS.test(p))) return null;
  const cut = p.search(/[<*{…]/);
  return (cut < 0 ? p : p.slice(0, p.lastIndexOf('/', cut) + 1)).replace(/\/$/, '') || null;
}

test('every repository path a public page names exists, or is build output', () => {
  const gitignore = read(repo, '.gitignore')
    .split('\n')
    .map((l) => l.trim());
  for (const l of BUILD_FOLDERS) assert.ok(gitignore.includes(l), `.gitignore has ${l}`);
  assertClean(pathProblems(publicDocs()), EXCEPTIONS);
});

test('the check finds a missing path, also in a committed store and beside a build copy', () => {
  const md = [
    '`packages/pxsig/src/nope.mjs`, `packages/dashboard/.pxsig/manifest.jsn`,',
    '`packages/dashboard/.pxsig/manifest.json`, `packages/pxsig/dist/index.js`,',
    '`packages/pxsig/docs/cli.md`, `docs/cli.md`, `docs/nope.md`',
  ].join('\n');
  assert.deepEqual(
    pathProblems([{ file: 'x.md', md }]).map((p) => `${p.line} ${p.text}`),
    ['1 packages/pxsig/src/nope.mjs', '1 packages/dashboard/.pxsig/manifest.jsn', '3 docs/nope.md']
  );
  // A path git does not track is missing, whatever is on disk (here: nothing tracked).
  assert.deepEqual(
    pathProblems([{ file: 'x.md', md: '`docs/cli.md`' }], { tracked: new Set() }).map(
      (p) => p.text
    ),
    ['docs/cli.md']
  );
  // An ignored folder that is not a build's is no excuse; docs/package.md's src/ is the package's.
  assert.deepEqual(
    pathProblems([
      { file: 'x.md', md: '`docs/report/nope.md`, `scripts/.cache/x.mjs`, `src/nope.mjs`' },
      { file: 'docs/package.md', md: '`src/nope.mjs`, `src/`, `bin/pxsig.mjs`, `test/installed/`' },
    ]).map((p) => `${p.file} ${p.text}`),
    ['x.md docs/report/nope.md', 'x.md scripts/.cache/x.mjs', 'docs/package.md src/nope.mjs']
  );
});

test('the ignored-folder reader reads build folders only, and honours `!`', () => {
  const pats = folderPatterns('.pxsig/\nreport/\ndist/\n!packages/keep/dist/\n# x/\n');
  assert.ok(!inIgnoredFolder('a/.pxsig/manifest.json', pats));
  assert.ok(!inIgnoredFolder('docs/report/x.md', pats));
  assert.ok(inIgnoredFolder('packages/pxsig/dist/x.js', pats));
  assert.ok(!inIgnoredFolder('packages/keep/dist/x.js', pats));
  assert.ok(!inIgnoredFolder('docs/cli.md', pats));
});

test('the path reader', () => {
  assert.equal(
    pathOf('packages/pxsig/src/lib/capture.mjs#L3'),
    'packages/pxsig/src/lib/capture.mjs'
  );
  assert.equal(pathOf('docs/cli.md'), 'docs/cli.md');
  assert.equal(pathOf('packages/<name>/README.md'), 'packages');
  assert.equal(pathOf('scripts/*.test.mjs'), 'scripts');
  assert.equal(pathOf('dashboard/src/ui/contract.ts'), 'dashboard/src/ui/contract.ts');
  assert.equal(pathOf('src/global.css.ts'), null);
  assert.equal(pathOf('src/global.css.ts', true), 'src/global.css.ts');
  assert.equal(pathOf('pnpm test'), null);
});
