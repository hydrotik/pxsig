/**
 * check.json as the server rewrites it (serve/report-rows.mjs `updateCheckRows`): a check of every
 * entry records the gate it ran with in `manifest`, as the CLI check does, for Help › Gate; a check.json
 * the server creates gets the CLI's other manifest keys. No server.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { serverGate, updateCheckRows } from '../src/serve/report-rows.mjs';
import { proj } from './enforcement-helpers.mjs';

const dir = mkdtempSync(join(tmpdir(), 'pxsig-report-rows-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const gate = { threshold: 40, minCells: 0, detail: false };
/**
 * A project state whose check.json is `check` (none when null); `manifest` is its run manifest.
 * @param {string} name
 * @param {Record<string, unknown> | null} check
 * @param {Record<string, unknown>} manifest
 */
function state(name, check, manifest) {
  const checkPath = join(dir, `${name}.json`);
  if (check) writeFileSync(checkPath, JSON.stringify(check));
  return /** @type {any} */ ({ name, checkPath, runPath: null, P: { config: {} }, manifest });
}
const read = (/** @type {{ checkPath: string }} */ S) =>
  JSON.parse(readFileSync(S.checkPath, 'utf8'));
const fresh = new Map([['a@light', { id: 'a@light', pass: true }]]);
const stories = [{ id: 'a@light' }];
/** What a check of every entry passes (`timing`); a partial one passes none. */
const timing = { concurrency: 1, renderWallMs: 1, pageLoads: 1, rustEngineMs: 1, totalMs: 1 };
const keys = { grid: 32, modes: { light: {} }, defaultMode: 'light' };

test("a full server check records the project's gate and keeps the manifest's other keys", () => {
  const S = state(
    'kept',
    {
      generatedAt: 't',
      summary: {},
      rows: [],
      manifest: { grid: 64, gate: {}, detail: false, modes: { light: {} }, defaultMode: 'light' },
    },
    { stories, gate, detail: true, ...keys }
  );
  updateCheckRows(S, (r) => fresh.get(r.id), fresh, timing);
  assert.deepEqual(read(S).manifest, {
    grid: 64,
    gate,
    modes: { light: {} },
    defaultMode: 'light',
  });
});

test('a check.json a full server check creates has the CLI manifest keys, the gate and detail: false', () => {
  const S = state('created', null, { stories, gate, detail: false, ...keys });
  updateCheckRows(S, (r) => fresh.get(r.id), fresh, timing);
  assert.deepEqual(read(S).manifest, { ...keys, gate, detail: false });
});

test("a partial re-check leaves the manifest's gate", () => {
  const created = state('partial-created', null, { stories, gate, ...keys });
  updateCheckRows(created, (r) => fresh.get(r.id), fresh);
  assert.deepEqual(read(created).manifest, keys);
  const before = { grid: 64, gate: { threshold: 24 } };
  const kept = state(
    'partial-kept',
    { generatedAt: 't', summary: {}, rows: [], manifest: before },
    { stories, gate, ...keys }
  );
  updateCheckRows(kept, (r) => fresh.get(r.id), fresh);
  assert.deepEqual(read(kept).manifest, before);
});

test('a decision leaves the manifest; so does a project whose manifest did not load', () => {
  const before = { grid: 64, gate: { threshold: 24 } };
  const decided = state(
    'decided',
    { generatedAt: 't', summary: {}, rows: [{ id: 'a@light', pass: false }], manifest: before },
    { stories, gate, ...keys }
  );
  updateCheckRows(decided, (r) => ({ ...r, approved: { at: 't', batch: 'b' } }));
  assert.deepEqual(read(decided).manifest, before);
  const failed = state(
    'failed',
    { generatedAt: 't', summary: {}, rows: [], manifest: before },
    { stories: [] }
  );
  updateCheckRows(failed, (r) => fresh.get(r.id), fresh, timing);
  assert.deepEqual(read(failed).manifest, before);
  const none = state('failed-created', null, { stories: [] });
  updateCheckRows(none, (r) => fresh.get(r.id), fresh, timing);
  assert.equal(read(none).manifest, undefined);
});

test("the server's gate: a PXSIG_ENFORCEMENT that does not resolve is said and enforced; a bug is thrown", (t) => {
  const said = t.mock.method(console, 'error', () => {});
  const before = process.env.PXSIG_ENFORCEMENT;
  process.env.PXSIG_ENFORCEMENT = 'bogus';
  try {
    const S = /** @type {any} */ ({ name: 'p', P: proj(undefined) });
    assert.equal(serverGate(S), 'enforce');
    assert.match(
      String(said.mock.calls[0].arguments[0]),
      /PXSIG_ENFORCEMENT takes "enforce"; got "bogus"/
    );
    assert.throws(() => serverGate(/** @type {any} */ ({ name: 'p', P: null })), TypeError);
  } finally {
    if (before === undefined) delete process.env.PXSIG_ENFORCEMENT;
    else process.env.PXSIG_ENFORCEMENT = before;
  }
});
