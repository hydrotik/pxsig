/**
 * The adapter `pxsig dashboard check` reads and the contract version it reports
 * (dashboard-check/adapter.mjs), against the dashboard's own built-in adapters: a build with no
 * pxsig-build.json (the prebuilt dashboard) and no adapter named reports the contract of the
 * built-in adapter pxsig picks by default, not 1.0.0.
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { dashboardSource } from '../src/dashboard.mjs';
import { checkAdapter } from '../src/dashboard-check/adapter.mjs';
import { tempDir } from './fixture.mjs';

const src = /** @type {string} */ (dashboardSource());
const load = (/** @type {string} */ f) => import(pathToFileURL(join(src, f)).href);
/** @type {import('../src/types/t4.js').DashboardBuildConfig} */
const { resolveAdapter } = await load('build-config.mjs');
/** @type {import('../src/types/t4.js').DashboardUiTools} */
const { readConformance } = await load('ui-tools.mjs');
const at = (/** @type {Partial<Parameters<typeof checkAdapter>[0]>} */ o) =>
  checkAdapter({
    spec: undefined,
    cwd: tempDir('check-adapter'),
    stamp: null,
    resolveAdapter,
    readConformance,
    ...o,
  });
const plain = readConformance(join(src, 'src', 'ui', 'adapters', 'plain'))?.contract;

test('a named adapter: it is the one read, with its own contract', () => {
  const r = at({ spec: 'plain', stamp: { adapterContract: '1.3.0' } });
  assert.equal(r.ui?.name, 'plain');
  assert.equal(r.contract, plain);
});

test("no adapter named: none is read for gaps; the contract is the stamp's, else the default built-in's", () => {
  const bare = at({});
  assert.equal(bare.ui, null);
  const fallback = resolveAdapter({ cwd: tempDir('check-adapter') });
  assert.equal(bare.contract, readConformance(fallback.dir)?.contract);
  assert.notEqual(bare.contract, '1.0.0');
  assert.equal(at({ stamp: { adapterContract: '1.3.0' } }).contract, '1.3.0');
});

test('an adapter that cannot be resolved: none read, the stamp or 1.0.0', () => {
  const missing = at({ spec: './no-such-adapter.tsx' });
  assert.equal(missing.ui, null);
  assert.equal(missing.contract, '1.0.0');
  assert.equal(
    at({ spec: './no-such-adapter.tsx', stamp: { adapterContract: '1.3.0' } }).contract,
    '1.3.0'
  );
});
