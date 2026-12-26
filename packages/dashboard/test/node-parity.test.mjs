/**
 * What the dashboard writes again of pxsig's Node side, held to it in process:
 *
 *   - the data's fields: what report.mjs `buildData` sends, what src/data/types.ts `Data` declares
 *     and what the fixtures' `data()` (every flows test, `pxsig dashboard check`) carries;
 *   - drift: src/data/drift.ts against lib/drift.mjs, on the same rows;
 *   - where a verdict's files are: each URL src/data/layout.ts builds from the data's `paths` is
 *     answered by the server's /p/<project>/ files (serve/pages.mjs) from where pxsig lays them out.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { buildData } from '../../pxsig/src/report.mjs';
import { drifts as nodeDrifts } from '../../pxsig/src/lib/drift.mjs';
import { openProject } from '../../pxsig/src/lib/workspace.mjs';
import { projectFile } from '../../pxsig/src/serve/pages.mjs';
import { data as fixtureData } from '../fixtures/scenarios.mjs';
import { drifts } from '../src/data/drift.ts';
import { packetUrl, storeFiles, storePath } from '../src/data/layout.ts';

/** A project folder with its config; removed after the test. @param {import('node:test').TestContext} t */
function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'pxsig-parity-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.git'));
  writeFileSync(join(root, 'pxsig.config.json'), JSON.stringify({ version: 1, name: 'ui' }));
  const P = openProject({ cwd: root });
  // No engine binary: buildData's `versions.engine` is then null, and nothing is spawned.
  return { root, P: { ...P, rustBin: join(root, 'no-engine') } };
}

/**
 * `Data`'s fields (true: required), and the keys of its one-line object fields, read from
 * src/data/types.ts (oxfmt formats it: one field per line, indented two spaces).
 */
function declared() {
  const text = readFileSync(new URL('../src/data/types.ts', import.meta.url), 'utf8');
  const start = text.indexOf('export interface Data {');
  const block = text.slice(start, text.indexOf('\n}\n', start));
  /** @type {Map<string, boolean>} */
  const fields = new Map();
  /** @type {Record<string, string[]>} */
  const inner = {};
  for (const m of block.matchAll(/^ {2}(\w+)(\?)?: (.*)$/gm)) {
    fields.set(m[1], !m[2]);
    if (m[3].startsWith('{ '))
      inner[m[1]] = [...m[3].matchAll(/(\w+)\??:/g)].map((x) => x[1]).sort();
  }
  return { fields, inner };
}

test("the data's fields: what the server sends, what the dashboard declares, what the fixtures carry", (t) => {
  const { fields, inner } = declared();
  assert.ok(fields.size > 20, `read ${fields.size} fields of Data`);
  const required = [...fields].filter(([, req]) => req).map(([k]) => k);
  const sent = buildData(project(t).P);
  const fixture = fixtureData({ rows: [], entries: [] });
  for (const [who, d] of /** @type {const} */ ([
    ['buildData', sent],
    ['the fixtures', fixture],
  ])) {
    assert.deepEqual(
      Object.keys(d).filter((k) => !fields.has(k)),
      [],
      `${who}: fields Data does not declare`
    );
    assert.deepEqual(
      required.filter((k) => !(k in d)),
      [],
      `${who}: fields Data requires`
    );
    for (const k of ['paths', 'versions'])
      assert.deepEqual(Object.keys(d[k]).sort(), inner[k], `${who}: ${k}`);
  }
});

test('drift: the dashboard decides it as lib/drift.mjs does', () => {
  const rows = [
    { pass: true, differs: true },
    { pass: true, differs: false, metrics: { ssim: 0.5 } },
    { pass: true, metrics: { ssim: 0.99 } },
    { pass: true, metrics: { ssim: 1 } },
    { pass: true, metrics: { ssim: null } },
    { pass: true, metrics: {} },
    { pass: true, metrics: null },
    { pass: true },
    { pass: false, differs: true },
    { pass: true, skipped: true, differs: true },
    { pass: true, flaky: true, differs: true },
    { pass: true, error: 'timeout', differs: true },
  ];
  for (const r of rows)
    assert.equal(
      drifts(/** @type {any} */ (r)),
      nodeDrifts(/** @type {any} */ (r)),
      JSON.stringify(r)
    );
});

// The second id holds what a URL path segment must encode (a manifest id may: lib/entry-id.mjs).
for (const id of ['ui-button--primary@dark', 'ui-button--a b#c%d@dark'])
  test(`a verdict's file URLs are the ones the server answers from the store (${id})`, async (t) => {
    const { P } = project(t);
    const files = {
      after: join(P.store.latest, `${id}.png`),
      heat: join(P.store.diffLatest, `${id}.diff.png`),
      baseSig: join(P.store.diffLatest, `${id}.baseline.png`),
      curSig: join(P.store.diffLatest, `${id}.current.png`),
      page: join(P.store.diffLatest, `${id}.diff.html`),
    };
    for (const [k, f] of Object.entries(files)) {
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, k);
    }
    // The baseline image comes out of the entry's .psig: there is none here, so the route says so.
    const S = { P, manifest: { stories: [{ id, sig: '.pxsig/baselines/none.psig' }] } };
    const srv = /** @type {any} */ ({ states: new Map([[P.name, S]]) });
    // As serve/create.mjs routes /p/<project>/<rest>.
    const server = createServer((req, res) => {
      const m = decodeURIComponent(new URL(String(req.url), 'http://x').pathname).match(
        /^\/p\/([^/]+)\/(.+)$/
      );
      if (m) projectFile(srv, req, res, m[1], m[2]);
      else res.writeHead(404).end();
    });
    await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(undefined)));
    t.after(() => server.close());
    const base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
    const urls = storeFiles(buildData(P).paths, id);
    for (const [k, f] of Object.entries(files)) {
      const r = await fetch(`${base}${urls[/** @type {keyof typeof urls} */ (k)]}`);
      assert.equal(r.status, 200, `${k}: ${urls[/** @type {keyof typeof urls} */ (k)]}`);
      assert.equal(await r.text(), readFileSync(f, 'utf8'), k);
    }
    const before = await fetch(`${base}${urls.before}`);
    assert.deepEqual([before.status, await before.json()], [404, { error: 'no baseline image' }]);
  });

test("a scenario's file URLs encode the tag, the name and the id", () => {
  const P = { diffRoot: '/d/', renders: '/r/', baselines: '/b/', rejected: '/x/' };
  const f = storeFiles(P, 'a--b#1@dark', { tag: 't 1', name: 'n?2' });
  assert.equal(f.before, '/r/t%201/control/a--b%231@dark.png');
  assert.equal(f.after, '/r/t%201/n%3F2/a--b%231@dark.png');
  assert.equal(f.page, '/d/t%201/n%3F2/a--b%231@dark.diff.html');
});

test('an id with a lone surrogate gets URLs instead of throwing', () => {
  const P = { diffRoot: '/d/', renders: '/r/', baselines: '/b/', rejected: '/x/' };
  assert.equal(storeFiles(P, 'a\uD800b').after, '/r/latest/a%EF%BF%BDb.png');
  assert.equal(storeFiles(P, '\u{1F600}').after, '/r/latest/%F0%9F%98%80.png');
});

test('the copied store path is decoded, so it names the file on disk', () => {
  const P = { diffRoot: '/p/x/diff/', renders: './renders/', baselines: '/b/', rejected: '/x/' };
  const f = storeFiles(P, 'ui-button--a b#c%d@dark');
  assert.equal(storePath(undefined, f.after), '.pxsig/renders/latest/ui-button--a b#c%d@dark.png');
  assert.equal(storePath('store', f.heat), 'store/diff/latest/ui-button--a b#c%d@dark.diff.png');
});

test("a rejection packet's URL encodes its folder as an id is, and its copied path is decoded", () => {
  const url = packetUrl('/p/x/reports/rejected/', 'reports/rejected/a%zz#b/');
  assert.equal(url, '/p/x/reports/rejected/a%25zz%23b/rejection.md');
  assert.equal(storePath(undefined, url), '.pxsig/reports/rejected/a%zz#b/rejection.md');
});

test('a URL with a % that starts no escape is copied as it is, not thrown on', () => {
  assert.equal(
    storePath('s', '/p/x/reports/rejected/a%zz/rejection.md'),
    's/reports/rejected/a%zz/rejection.md'
  );
});
