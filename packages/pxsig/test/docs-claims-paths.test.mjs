/**
 * docs-claims-paths.test.mjs — the repository paths the public pages name exist. A path is an
 * inline code span with no space that starts with one of the repository's folders (`packages/`,
 * `scripts/`, `docs/`, `schema/`, `.github/`, `crates/`, …), or a file with a known extension
 * under a package's folder name (`dashboard/src/ui/contract.ts`, from packages/). It exists when
 * it is there from the repository root or from a package's folder (docs/package.md describes the
 * package: `schema/project.json`), or, as written, it is build output the root .gitignore leaves
 * out (`packages/pxsig/dist/`, `packages/cli-dist/`): a page may name what a build writes.
 *
 * `<placeholder>` segments and globs (`*`, `{a,b}`) stop the path: what comes before must exist.
 * A `#anchor` or `:line` is not part of it. Fenced blocks are commands and examples, not read.
 *
 *   node --test packages/pxsig/test/docs-claims-paths.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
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
  {
    file: 'docs/releasing.md',
    text: 'dashboard/BUILD.json',
    why: 'in the pxsig package: packages/pxsig/dashboard/BUILD.json, which every dashboard build writes (git-ignored)',
  },
];

const ROOTS =
  /^(?:packages|scripts|docs|schema|\.github|crates|examples|changelog\.d|tools|types|docker|patches)\//;
const PACKAGES = readdirSync(join(repo, 'packages'));
const EXT = /\.(?:mjs|cjs|js|ts|tsx|mts|d\.ts|rs|json|md|ya?ml|toml|sh)$/;

/** The root .gitignore's folder patterns, as tests on a repository-relative path. */
function ignoredDirs() {
  return read(repo, '.gitignore')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.endsWith('/') && !l.startsWith('#') && !l.startsWith('!'))
    .map((l) => {
      const body = l.replace(/^\//, '').slice(0, -1);
      const re = body.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
      // A pattern with a slash is anchored at the root; one without matches any folder's name.
      return new RegExp(l.slice(0, -1).includes('/') ? `^${re}/` : `(?:^|/)${re}/`);
    });
}

/**
 * The path a code span names, cut at a placeholder or glob, or null when it names none.
 * @param {string} code
 */
export function pathOf(code) {
  if (/\s/.test(code) || /^[a-z]+:\/\//.test(code)) return null;
  const p = code.replace(/[#:].*$/, '');
  const pkgRelative = PACKAGES.includes(p.split('/')[0]) && p.includes('/') && EXT.test(p);
  if (!ROOTS.test(p) && !pkgRelative) return null;
  const cut = p.search(/[<*{…]/);
  return (cut < 0 ? p : p.slice(0, p.lastIndexOf('/', cut) + 1)).replace(/\/$/, '') || null;
}

test('every repository path a public page names exists, or is build output', () => {
  const ignored = ignoredDirs();
  const bases = ['', ...PACKAGES.map((p) => `packages/${p}/`), 'packages/'];
  /** @param {string} p */
  const found = (p) =>
    bases.some((b) => existsSync(join(repo, b + p))) || ignored.some((re) => re.test(`${p}/`));
  /** @type {Problem[]} */
  const out = [];
  for (const { file, md } of publicDocs())
    for (const { code, line, block } of codeOf(md)) {
      const p = block ? null : pathOf(code);
      if (p && !found(p)) out.push({ file, line, text: p, what: 'no such file or folder' });
    }
  assertClean(out, EXCEPTIONS);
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
  assert.equal(pathOf('pnpm test'), null);
});
