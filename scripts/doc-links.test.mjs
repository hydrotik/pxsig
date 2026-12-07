import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { darkSources, leftLinks, lightOnly, versionLinks } from './lib/doc-links.mjs';

const script = fileURLToPath(new URL('./pack-manifest.mjs', import.meta.url));
const U = 'https://github.com/hydrotik/pxsig';

test('links to main and out of the package are pinned to the tag; the rest are left alone', () => {
  const md = [
    `[cli](${U}/blob/main/docs/cli.md) [tree](${U}/tree/main/examples)`,
    '[server](../../docs/server.md#routes) [ui](src/ui/README.md) [top](#usage)',
    '[npm](https://www.npmjs.com/package/pxsig) [abs](/docs/x.md) [far](../../../elsewhere.md)',
    '[titled](../../docs/a.md "A")',
  ].join('\n');
  const held = (/** @type {string} */ p) => p === 'src/ui/README.md';
  const out = versionLinks(md, { version: '0.7.0', source: 'packages/dashboard/README.md', held });
  assert.equal(
    out,
    [
      `[cli](${U}/blob/v0.7.0/docs/cli.md) [tree](${U}/tree/v0.7.0/examples)`,
      `[server](${U}/blob/v0.7.0/docs/server.md#routes) [ui](src/ui/README.md) [top](#usage)`,
      '[npm](https://www.npmjs.com/package/pxsig) [abs](/docs/x.md) [far](../../../elsewhere.md)',
      '[titled](../../docs/a.md "A")',
    ].join('\n')
  );
  assert.deepEqual(leftLinks(md, held), [
    `${U}/blob/main/`,
    `${U}/tree/main/`,
    '../../docs/server.md#routes',
    '../../../elsewhere.md',
  ]);
  assert.deepEqual(leftLinks(out, held), ['../../../elsewhere.md']);
});

test('images go to raw.githubusercontent.com at the tag; HTML src and href are pinned like links', () => {
  const R = 'https://raw.githubusercontent.com/hydrotik/pxsig';
  const md = [
    '<img src="docs/shots/a.png" width="900" alt="A"> <a href="docs/cli.md#flags">cli</a>',
    "![b](docs/shots/b.png) [![badge](docs/badge.svg)](docs/ci.md) <img src='LICENSE.png'>",
    `<img src="${R}/main/docs/shots/c.png"> <a href="https://example.com/x">ext</a> <a href="#top">top</a>`,
    '[held](LICENSE) <img src="held.png"> [up](../out.md) ![ext](https://example.com/i.png)',
  ].join('\n');
  const held = (/** @type {string} */ p) => p === 'LICENSE' || p === 'held.png';
  const out = versionLinks(md, { version: '0.7.5', source: 'README.md', held });
  assert.equal(
    out,
    [
      `<img src="${R}/v0.7.5/docs/shots/a.png" width="900" alt="A"> <a href="${U}/blob/v0.7.5/docs/cli.md#flags">cli</a>`,
      `![b](${R}/v0.7.5/docs/shots/b.png) [![badge](${R}/v0.7.5/docs/badge.svg)](${U}/blob/v0.7.5/docs/ci.md) <img src='${R}/v0.7.5/LICENSE.png'>`,
      `<img src="${R}/v0.7.5/docs/shots/c.png"> <a href="https://example.com/x">ext</a> <a href="#top">top</a>`,
      '[held](LICENSE) <img src="held.png"> [up](../out.md) ![ext](https://example.com/i.png)',
    ].join('\n')
  );
  assert.deepEqual(leftLinks(md, held), [
    `${R}/main/`,
    'docs/shots/b.png',
    'docs/badge.svg',
    'docs/ci.md',
    '../out.md',
    'docs/shots/a.png',
    'docs/cli.md#flags',
    'LICENSE.png',
  ]);
  assert.deepEqual(leftLinks(out, held), ['../out.md']);
});

test("a <picture> source's srcset is pinned to raw.githubusercontent.com like an img src", () => {
  const R = 'https://raw.githubusercontent.com/hydrotik/pxsig';
  const md = [
    '<picture>',
    '  <source media="(prefers-color-scheme: dark)" srcset="docs/shots/w-dark.png">',
    '  <img src="docs/shots/w-light.png" width="900" alt="W">',
    '</picture>',
  ].join('\n');
  const none = () => false;
  assert.deepEqual(leftLinks(md, none), ['docs/shots/w-light.png', 'docs/shots/w-dark.png']);
  const out = versionLinks(md, { version: '0.7.8', source: 'README.md', held: none });
  assert.ok(out.includes(`srcset="${R}/v0.7.8/docs/shots/w-dark.png"`), out);
  assert.ok(out.includes(`src="${R}/v0.7.8/docs/shots/w-light.png"`), out);
  assert.deepEqual(leftLinks(out, none), []);
});

test('a srcset that is not one bare URL (descriptor, several URLs, padding, empty) is left as written, and reported', () => {
  const attrs = [
    'srcset="a.png 1x, b.png 2x"',
    'srcset="c.png 2x"',
    'srcset=" a.png "',
    'srcset="a.png,b.png"',
    'srcset=""',
    // Other spellings: upper case, spaces around `=`, unquoted.
    'SRCSET="a.png"',
    'srcset = "a.png"',
    'srcset=a.png',
    "SrcSet='a.png'",
  ];
  const md = attrs.map((a) => `<source ${a}>`).join('\n');
  const none = () => false;
  assert.equal(versionLinks(md, { version: '0.7.8', source: 'README.md', held: none }), md);
  assert.deepEqual(
    leftLinks(md, none),
    attrs.map((a) => `${a} (not one URL: not pinned)`)
  );
});

test('data-srcset is not a srcset: never pinned', () => {
  const md = '<img data-srcset="a.png" src="b.png">';
  const out = versionLinks(md, { version: '0.7.8', source: 'README.md', held: () => false });
  assert.ok(out.includes('data-srcset="a.png"'), out);
  assert.deepEqual(
    leftLinks(md, () => false),
    ['b.png']
  );
});

test('a single-URL srcset is reported only while it is relative and not held', () => {
  const R = 'https://raw.githubusercontent.com/hydrotik/pxsig';
  const md = `<source srcset="held.png"> <source srcset="${R}/v0.7.8/x.png"> <source srcset="gone.png">`;
  assert.deepEqual(
    leftLinks(md, (p) => p === 'held.png'),
    ['gone.png']
  );
});

test("lightOnly drops a picture's dark source line and keeps the img", () => {
  const md = [
    '<picture>',
    '  <source media="(prefers-color-scheme: dark)" srcset="d.png">',
    '  <img src="l.png" width="900" alt="W">',
    '</picture>',
  ].join('\n');
  assert.deepEqual(darkSources(md), [
    '<source media="(prefers-color-scheme: dark)" srcset="d.png">',
  ]);
  const out = lightOnly(md);
  assert.equal(
    out,
    ['<picture>', '  <img src="l.png" width="900" alt="W">', '</picture>'].join('\n')
  );
  assert.deepEqual(darkSources(out), []);
});

test(
  'pack-manifest pins a README by its repository.directory; --check fails one that links to main',
  {
    skip:
      spawnSync('npm', ['--version'], { shell: process.platform === 'win32' }).status !== 0 &&
      'npm is not on PATH',
  },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'pxsig-doc-links-'));
    /** @param {string} cwd @param {string} to */
    const pack = (cwd, to) =>
      spawnSync('npm', ['pack', '--ignore-scripts', '--pack-destination', to], {
        cwd,
        encoding: 'utf8',
        shell: process.platform === 'win32',
      });
    try {
      const pkg = join(dir, 'pkg');
      for (const d of [pkg, join(dir, 'a'), join(dir, 'b')]) mkdirSync(d, { recursive: true });
      writeFileSync(
        join(pkg, 'package.json'),
        JSON.stringify({
          name: 'doc-links-fixture',
          version: '1.2.3',
          repository: { type: 'git', url: `git+${U}.git`, directory: 'packages/fixture' },
        })
      );
      const dark =
        '<source media="(prefers-color-scheme: dark)" srcset="https://example.com/d.png">';
      const readme = `[cli](${U}/blob/main/docs/cli.md) [guide](../../docs/guide.md)\n<picture>\n  ${dark}\n  <img src="https://example.com/l.png">\n</picture>\n`;
      writeFileSync(join(pkg, 'README.md'), readme);
      writeFileSync(join(pkg, 'LICENSE'), 'MIT\n');
      assert.equal(pack(pkg, join(dir, 'a')).status, 0);
      const before = spawnSync(
        process.execPath,
        [script, '--check', join(dir, 'a', readdirSync(join(dir, 'a'))[0])],
        { encoding: 'utf8' }
      );
      assert.equal(before.status, 1);
      assert.match(
        before.stderr,
        /README\.md: https:\/\/github\.com\/hydrotik\/pxsig\/blob\/main\//
      );
      assert.match(before.stderr, /README\.md: \.\.\/\.\.\/docs\/guide\.md/);
      // A packed README that still has a dark-theme <source> fails the check.
      assert.ok(before.stderr.includes(`README.md: ${dark}`), before.stderr);
      assert.equal(spawnSync(process.execPath, [script, pkg]).status, 0);
      assert.equal(
        readFileSync(join(pkg, 'README.md'), 'utf8'),
        `[cli](${U}/blob/v1.2.3/docs/cli.md) [guide](${U}/blob/v1.2.3/docs/guide.md)\n<picture>\n  <img src="https://example.com/l.png">\n</picture>\n`
      );
      assert.equal(pack(pkg, join(dir, 'b')).status, 0);
      const after = spawnSync(
        process.execPath,
        [script, '--check', join(dir, 'b', readdirSync(join(dir, 'b'))[0])],
        { encoding: 'utf8' }
      );
      assert.equal(after.status, 0, after.stderr);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
);
