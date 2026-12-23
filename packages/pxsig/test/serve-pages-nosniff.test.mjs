// Every answer serve/pages.mjs gives (a project's files under `/p/<project>/…`, the dashboard
// under `/report/…`, and their errors) carries `X-Content-Type-Options: nosniff`, so a browser
// never runs a served file as another type than the one it is sent as. In process: the two
// handlers behind a plain HTTP server, on a fake project with a `.psig` written here. A project's
// files also carry a sandboxing Content-Security-Policy.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { dashboardDir, useDashboard } from '../src/report.mjs';
import { projectFile, reportFile, STORE_CSP } from '../src/serve/pages.mjs';
/** @import { ServeContext } from '../src/types/serve.js' */

const dir = mkdtempSync(join(tmpdir(), 'pxsig-pages-'));
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const before0 = dashboardDir;
/** @type {import('node:http').Server} */
let server;
let base = '';

/**
 * A `.psig` with a header and one image section (docs/spec.md: "PSIG", u16 LE version, u32 LE
 * header length, the JSON header, the sections).
 * @param {Buffer} image
 */
function psig(image) {
  const sha256 = createHash('sha256').update(image).digest('hex');
  const head = Buffer.from(
    JSON.stringify({
      encryption: 'none',
      sections: [{ name: 'image', length: image.length, sha256 }],
    })
  );
  const pre = Buffer.alloc(10);
  pre.write('PSIG', 0, 'latin1');
  pre.writeUInt16LE(1, 4);
  pre.writeUInt32LE(head.length, 6);
  return Buffer.concat([pre, head, image]);
}

before(async () => {
  const store = join(dir, '.pxsig');
  for (const sub of ['renders', 'diffs', 'reports/rejected', 'baselines'])
    mkdirSync(join(store, sub), { recursive: true });
  writeFileSync(join(store, 'baselines', 'a.psig'), psig(PNG));
  writeFileSync(join(store, 'renders', 'a.png'), PNG);
  writeFileSync(join(store, 'diffs', 'a.png'), PNG);
  writeFileSync(join(store, 'diffs', 'a.diff.html'), '<!doctype html><script>alert(1)</script>');
  writeFileSync(join(store, 'renders', 'a.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  writeFileSync(join(store, 'reports', 'rejected', 'a.json'), '{}');
  const dash = join(dir, 'dashboard');
  mkdirSync(dash);
  writeFileSync(join(dash, 'index.html'), '<!doctype html><title>pxsig</title>');
  writeFileSync(join(dash, 'app.js'), 'console.log(1);\n');
  useDashboard(dash);
  const srv = /** @type {ServeContext} */ (
    /** @type {unknown} */ ({
      ws: { root: dir },
      allowedOrigins: new Set(),
      states: new Map([
        [
          'demo',
          {
            P: {
              workspaceRoot: dir,
              store: { root: store, diffs: join(store, 'diffs'), reports: join(store, 'reports') },
            },
            manifest: { stories: [{ id: 'a', sig: '.pxsig/baselines/a.psig' }] },
          },
        ],
      ]),
    })
  );
  server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(/** @type {string} */ (req.url), 'http://x').pathname);
    const pm = path.match(/^\/p\/([^/]+)\/(.+)$/);
    if (pm) return projectFile(srv, req, res, pm[1], pm[2]);
    return reportFile(srv, req, res, path);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
});
after(() => {
  server.close();
  useDashboard(before0);
  rmSync(dir, { recursive: true, force: true });
});

for (const [path, status] of /** @type {[string, number][]} */ ([
  ['/p/demo/renders/base/a.png', 200],
  ['/p/demo/renders/base/missing.png', 404],
  ['/p/demo/sig/a', 200],
  ['/p/demo/renders/a.png', 200],
  ['/p/demo/diffs/a.png', 200],
  ['/p/demo/reports/rejected/a.json', 200],
  ['/p/demo/renders/..%2F..%2Fx', 404],
  ['/p/nope/renders/a.png', 404],
  ['/report/', 200],
  ['/report/app.js', 200],
  ['/report/missing.js', 404],
])) {
  test(`${path}: ${status}, with X-Content-Type-Options: nosniff`, async () => {
    for (const method of ['GET', 'HEAD']) {
      const r = await fetch(base + path, { method });
      assert.equal(r.status, status, `${method} ${path}`);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff', `${method} ${path}`);
    }
  });
}

test('a project file is sandboxed: no script, no origin of the dashboard', async () => {
  assert.match(STORE_CSP, /(^|; )sandbox(;|$)/);
  assert.match(STORE_CSP, /default-src 'none'/);
  // What the engine's diff pages use: the server's images and their own inline styles.
  assert.match(STORE_CSP, /img-src 'self' data:/);
  assert.match(STORE_CSP, /style-src 'unsafe-inline'/);
  for (const path of [
    '/p/demo/diffs/a.diff.html',
    '/p/demo/renders/a.svg',
    '/p/demo/renders/a.png',
    '/p/demo/renders/base/a.png',
    '/p/demo/renders/missing.html',
  ]) {
    const r = await fetch(base + path);
    assert.equal(r.headers.get('content-security-policy'), STORE_CSP, path);
    const etag = r.headers.get('etag');
    if (!etag) continue;
    const again = await fetch(base + path, { headers: { 'if-none-match': etag } });
    assert.equal(again.status, 304, path);
    assert.equal(again.headers.get('content-security-policy'), STORE_CSP, `${path}: 304`);
  }
  // The dashboard's own page keeps its own policy, which runs its script.
  const page = await fetch(`${base}/report/`);
  assert.doesNotMatch(page.headers.get('content-security-policy') ?? '', /sandbox/);
});
