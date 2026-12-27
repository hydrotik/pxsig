#!/usr/bin/env node
/**
 * check-dashboard-tar.mjs — a pxsig-dashboard.tar.gz holds a top-level dashboard/ folder and
 * nothing else, before it is unpacked (release.yml: the dashboard job's release asset, and the
 * last release's asset that dashboard-drift compares with).
 *
 *   node scripts/check-dashboard-tar.mjs <pxsig-dashboard.tar.gz>
 *
 * Lists the archive with `tar tzf` (GNU tar on Linux, bsdtar elsewhere) and refuses any entry
 * outside dashboard/ (`./dashboard/` counts as inside), any absolute path and any `..` segment.
 * Exit: 0 only dashboard/ · 1 another entry, each named · 2 usage, or tar could not list it.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * The entries of a listing that may not be unpacked: outside dashboard/, absolute, or with a
 * `..` segment.
 * @param {string[]} entries
 */
export const strayEntries = (entries) =>
  entries.filter(
    (e) => e !== '' && (!/^(\.\/)?dashboard(\/|$)/.test(e) || /(^\/|(^|\/)\.\.(\/|$))/.test(e))
  );

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: node scripts/check-dashboard-tar.mjs <pxsig-dashboard.tar.gz>');
    process.exit(2);
  }
  const r = spawnSync('tar', ['tzf', file], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) {
    console.error(`[check-dashboard-tar] tar could not list ${file}: ${r.stderr || r.error}`);
    process.exit(2);
  }
  const stray = strayEntries(r.stdout.split(/\r?\n/));
  if (stray.length) {
    console.error(`[check-dashboard-tar] ${file} holds more than a top-level dashboard/ folder:`);
    for (const e of stray.slice(0, 20)) console.error(`  ${e}`);
    process.exit(1);
  }
  console.log(`[check-dashboard-tar] ok · ${file}: only dashboard/`);
}
