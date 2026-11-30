// The hydrotik adapter's `packagesIn`: package name → folder, from a checkout's package folders;
// `dsFolderProblem`: a folder without the design-system packages or their installed dependencies
// is refused up front, in one line that names the fix and never the folder's path.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { dsFolderProblem, packagesIn } from '../src/ui/adapters/hydrotik/vite.mjs';

test('packagesIn keys each package by its name and skips a package.json with no name', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'pxsig-packages-in-'));
  /** @param {string} dir @param {string} text */
  const pkg = (dir, text) => {
    mkdirSync(path.join(root, dir), { recursive: true });
    writeFileSync(path.join(root, dir, 'package.json'), text);
  };
  pkg('packages/ds', '{"name":"@x/ds"}');
  pkg('packages/private', '{"private":true}');
  pkg('apps/site', '{"name":"site"}');
  pkg('apps/broken', '{not json');
  assert.deepEqual(packagesIn(root), {
    '@x/ds': path.join(root, 'packages', 'ds'),
    site: path.join(root, 'apps', 'site'),
  });
});

test('dsFolderProblem: missing packages, then dependencies not installed, then ok', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'pxsig-ds-folder-'));
  /** @param {string} dir @param {object} json */
  const write = (dir, json) => {
    mkdirSync(path.join(root, dir), { recursive: true });
    writeFileSync(path.join(root, dir, 'package.json'), JSON.stringify(json));
  };
  /** @param {string | null} p */
  const checked = (p) => {
    assert.ok(p);
    assert.ok(!p.includes(root) && !p.includes(tmpdir()), 'no path in the message');
    assert.ok(!p.includes('\n'), 'one line');
    return p;
  };
  assert.match(
    checked(dsFolderProblem(root)),
    /@hydrotik\/design-system not found in the design-system folder \(PXSIG_DS_SOURCE\)/
  );
  write('packages/ds', {
    name: '@hydrotik/design-system',
    dependencies: { 'lucide-react': '1' },
  });
  write('packages/tokens', { name: '@hydrotik/tokens' });
  write('packages/theme', { name: '@hydrotik/theme-provider' });
  assert.match(
    checked(dsFolderProblem(root)),
    /has no installed dependencies \(@vanilla-extract\/css and 3 more missing\): run `pnpm install` in that folder/
  );
  for (const dep of [
    '@vanilla-extract/css',
    '@vanilla-extract/recipes',
    'recharts',
    'lucide-react',
  ])
    write(`packages/ds/node_modules/${dep}`, { name: dep });
  assert.equal(dsFolderProblem(root), null);
});
