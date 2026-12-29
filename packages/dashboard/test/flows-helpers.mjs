/**
 * flows-helpers.mjs — what the dashboard's browser tests share. `launchChromium()` launches the
 * browser, or gives the skip reason when it does not launch (`noChromium()`); `buildAdapter()` builds
 * an adapter with the dashboard's own Vite setup, and `openBuilt()` opens such a build in a page.
 * For the flows tests, `setupFlows()` serves the flows dashboard (flows-build.mjs) over HTTP and
 * launches Chromium before a file's tests (and cleans up after), and `open()` opens a page on the
 * mocked server.
 */
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { load } from '../../pxsig/src/dashboard-check/capture.mjs';
import { sampleImages } from '../../pxsig/src/dashboard-check/server.mjs';
import { buildFlows } from './flows-build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dashboard = path.dirname(here);
const repo = path.resolve(dashboard, '..', '..');
const require = createRequire(path.join(dashboard, '../pxsig/package.json'));

export let browser = null;
export let skip = false;
let out = null;
let server = null;
export let base = null;

/**
 * The skip reason when Chromium does not launch. CI sets PXSIG_TEST_STRICT=1 (ci.yml, the
 * `dashboard` job), and there the launch error is thrown instead: a broken browser install fails,
 * not skips.
 * @param {unknown} e the launch error
 */
export function noChromium(e) {
  if (process.env.PXSIG_TEST_STRICT === '1') throw e;
  return `no Chromium (${String(/** @type {Error} */ (e).message).split('\n')[0]})`;
}

/**
 * Launches Chromium with `options` (PXSIG_CHROMIUM names its executable): the browser and
 * `skip: false`, or no browser and `skip`, the reason it did not launch (`noChromium()`).
 * @param {Record<string, unknown>} [options] Playwright's launch options
 * @returns {Promise<{ browser: any, skip: string | false }>}
 */
export async function launchChromium(options = {}) {
  try {
    const { chromium } = require('playwright');
    const executable = process.env.PXSIG_CHROMIUM
      ? { executablePath: process.env.PXSIG_CHROMIUM }
      : {};
    return { browser: await chromium.launch({ ...options, ...executable }), skip: false };
  } catch (e) {
    return { browser: null, skip: noChromium(e) };
  }
}

/**
 * Builds `adapter` (a built-in name or a path) with the dashboard's own Vite setup into `outDir`,
 * as the shipped build is (one classic script, as in classic/ of `pxsig dashboard build`'s
 * output). `root` builds that folder's page (a test harness) in place of the dashboard's.
 * @param {string} adapter
 * @param {string} outDir
 * @param {{ root?: string }} [opts]
 */
export async function buildAdapter(adapter, outDir, { root } = {}) {
  const { build, version } = await import('vite');
  const react = (await import('@vitejs/plugin-react')).default;
  const { vanillaExtractPlugin } = await import('@vanilla-extract/vite-plugin');
  const { dashboardConfig } = await import('../build-config.mjs');
  const config = await dashboardConfig({
    adapter,
    cwd: repo,
    outDir,
    resolveFrom: [dashboard],
    react,
    vanillaExtractPlugin,
    viteVersion: version,
  });
  await build({ ...config, ...(root ? { root } : {}), configFile: false, logLevel: 'silent' });
  return outDir;
}

/**
 * A new page on the build in `dir`, served at `http://<host>/` (the page reads its own URL);
 * nothing else loads. `errors` collects the page's uncaught errors.
 * @param {any} b the browser
 * @param {string} dir
 * @param {string} host
 * @param {{ width: number, height: number }} [viewport]
 */
export async function openBuilt(b, dir, host, viewport) {
  const page = await b.newPage(viewport ? { viewport } : {});
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**', (route) => route.abort());
  await page.route(`http://${host}/**`, (route) => {
    const file = path.join(dir, new URL(route.request().url()).pathname);
    return existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });
  await page.goto(`http://${host}/index.html`);
  return { page, errors };
}

/**
 * Serves the flows dashboard and launches Chromium before the calling file's tests; closes and
 * removes them after. The build is the folder in PXSIG_FLOWS_BUILD, which test/run.mjs sets for
 * the suite; when PXSIG_FLOWS_BUILD is unset (a file run on its own), the file builds its own.
 */
export function setupFlows() {
  before(async () => {
    ({ browser, skip } = await launchChromium());
    if (skip) return;
    let dir = process.env.PXSIG_FLOWS_BUILD;
    if (!dir) {
      dir = out = mkdtempSync(path.join(tmpdir(), 'pxsig-flows-'));
      await buildFlows(dir);
    }
    // Served under /report/ over HTTP, as the server serves it (so the page talks to /__pxsig/).
    server = createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      let file = path.join(
        dir,
        decodeURIComponent(u.pathname.replace(/^\/report\/?/, '')) || 'index.html'
      );
      if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, 'index.html');
      if (!existsSync(file)) return res.writeHead(404).end();
      res.writeHead(200, {
        'content-type': file.endsWith('.html')
          ? 'text/html'
          : file.endsWith('.js')
            ? 'text/javascript'
            : file.endsWith('.css')
              ? 'text/css'
              : 'application/octet-stream',
      });
      createReadStream(file).pipe(res);
    });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    await browser?.close();
    server?.close();
    if (out) rmSync(out, { recursive: true, force: true });
  });
}

// --- data: the shared scenarios (fixtures/scenarios.mjs, also what `pxsig dashboard check` renders)

/**
 * A page on the mocked server. `events` is the SSE stream body; `posts` collects every POST;
 * `approving` is the status answer's (unset: unknown, as from an older server). `images` serves
 * the sample PNGs under /p/demo/, as the screens server does, so the inspector draws its stage; a
 * function picks them per path (a `sampleImages()` result, or null for a 404).
 * `routes(page)` adds the caller's own routes before the page loads; they take precedence.
 * `width`: the viewport's width in CSS px (1280 by default; the height is 900).
 */
export async function open(
  d,
  {
    hash = '',
    events = 'event: hello\ndata: {}\n\n',
    answers = {},
    init = null,
    approving,
    images = false,
    routes = null,
    width = 1280,
  } = {}
) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  if (init) await page.addInitScript(init);
  const posts = [];
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/__pxsig/**', async (route) => {
    const req = route.request();
    const name = new URL(req.url()).pathname.replace('/__pxsig/', '');
    if (name === 'events')
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
        body: `retry: 60000\n${events}`,
      });
    if (name === 'data') return route.fulfill({ json: d });
    if (name === 'status') return route.fulfill({ json: approving ? { approving } : {} });
    if (name === 'projects')
      return route.fulfill({
        json: {
          projects: [
            { name: 'demo', root: '.', entries: d.check?.rows.length ?? 0, integrity: null },
          ],
        },
      });
    if (req.method() === 'POST') {
      posts.push({ name, body: req.postDataJSON() });
      const a = answers[name] ?? { ok: true };
      return route.fulfill(a.status ? { status: a.status, json: a.json } : { json: a });
    }
    return route.fulfill({ status: 404, json: { error: 'not found' } });
  });
  const sample = images === true ? sampleImages() : null;
  await page.route('**/p/demo/**', async (route) => {
    const u = new URL(route.request().url()).pathname;
    const png = typeof images === 'function' ? await images(u) : sample;
    if (!png || !u.endsWith('.png')) return route.fulfill({ status: 404, body: '' });
    const body = u.includes('/diffs/') ? png.diff : u.includes('/base') ? png.baseline : png.render;
    return route.fulfill({ status: 200, contentType: 'image/png', body });
  });
  if (routes) await routes(page);
  // One retry on Windows' ERR_NO_BUFFER_SPACE, as `pxsig dashboard check` does.
  await load(page, `${base}/report/${hash}`);
  return { page, posts, errors };
}

/**
 * Waits until the inspector's stage is drawn: the image comparison is there and nothing is busy.
 * @param {import('playwright').Page} page
 */
export const ready = async (page) => {
  await page.getByRole('group', { name: 'Image comparison' }).waitFor();
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
};

/**
 * The first post named `name`, waiting up to 5 s.
 * @param {{ name: string, body?: Record<string, unknown> }[]} posts `open()`'s posts
 * @param {string} name
 */
export const posted = async (posts, name) => {
  for (let i = 0; i < 100 && !posts.some((p) => p.name === name); i++)
    await new Promise((r) => setTimeout(r, 50));
  return posts.find((p) => p.name === name);
};
