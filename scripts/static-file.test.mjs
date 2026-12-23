// lib/static-file.mjs: the examples' static server keeps requests inside its folder, and a
// malformed escape is answered, not thrown.
import { strict as assert } from 'node:assert';
import path from 'node:path';
import { test } from 'node:test';
import { staticFile } from './lib/static-file.mjs';

const root = path.resolve('/x/storybook-static');

test('a path inside the folder names its file; the folder itself is allowed', () => {
  assert.equal(staticFile(path, root, '/iframe.html'), path.join(root, 'iframe.html'));
  assert.equal(staticFile(path, root, '/a%20b/c.js'), path.join(root, 'a b', 'c.js'));
  assert.equal(staticFile(path, root, '/'), root);
});

test('a sibling folder whose name starts with the root name is refused, as is one above', () => {
  assert.equal(staticFile(path, root, '/%2e%2e%2fstorybook-static-other%2fsecret.txt'), 403);
  assert.equal(staticFile(path, root, '/%2e%2e%2f%2e%2e%2fetc%2fpasswd'), 403);
});

test('a malformed escape is a 400', () => {
  assert.equal(staticFile(path, root, '/%E0%A4%A'), 400);
});
