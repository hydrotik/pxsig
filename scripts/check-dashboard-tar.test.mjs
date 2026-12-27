// check-dashboard-tar.mjs: a dashboard archive may hold only a top-level dashboard/ folder.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strayEntries } from './check-dashboard-tar.mjs';

test('dashboard/ and ./dashboard/ entries pass, with the blank last line of a listing', () => {
  assert.deepEqual(
    strayEntries([
      'dashboard/',
      'dashboard/BUILD.json',
      './dashboard/classic/index.html',
      'dashboard',
      '',
    ]),
    []
  );
});

test('anything else is named: another folder, a look-alike, an absolute path, a parent segment', () => {
  assert.deepEqual(
    strayEntries([
      'dashboard/ok.js',
      'other/x',
      'dashboards/x',
      '/dashboard/x',
      'dashboard/../x',
      'dashboard/a/..',
      'README.md',
    ]),
    ['other/x', 'dashboards/x', '/dashboard/x', 'dashboard/../x', 'dashboard/a/..', 'README.md']
  );
});
