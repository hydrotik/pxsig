/**
 * server-helpers.mjs — the stand-in Storybook, the `pxsig serve` launcher and the probes that
 * server-flow.test.mjs and server-lifecycle.test.mjs share.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readToken } from '../src/lib/guard.mjs';
import { errorCode } from '../src/lib/retry.mjs';
import { hasChromium } from './chromium.mjs';
import { hasRust, rustBin, testEnv, testHome } from './fixture.mjs';
import { dashboardDir } from './guard-helpers.mjs';
import { startServer } from './server-proc.mjs';
export { freePort } from './server-proc.mjs';
import { skipUnless } from './strict.mjs';

/** @import { IndexStory } from '../src/types.js' */
/** @typedef {ReturnType<typeof import('./fixture.mjs').fixture>} Fixture */
/**
 * The keys of the server's POST answers these tests read; each answer has those of its action
 * (docs/server.md).
 * @typedef {{
 *   registered: string[],
 *   queued: string[],
 *   skipped: { name?: string, id?: string, why: string }[],
 *   applied: { action: string, result: string }[],
 *   approved: string[],
 *   entry?: { state?: string, note?: string, noteKept?: false } | null,
 *   notice?: string,
 *   error?: string,
 * }} PostAnswer
 */

export const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

export const needs =
  skipUnless(hasRust, 'Rust binary not built') || skipUnless(hasChromium, 'no Chromium');

/**
 * Reset (TCP RST) the first `n` connections `server` accepts, as a loaded machine's socket layer
 * can: the client sees ECONNRESET (fetch) or net::ERR_CONNECTION_RESET (Chromium).
 * @param {import('node:net').Server} server
 * @param {number} n
 * @returns {{ readonly dropped: number }}
 */
export function dropFirst(server, n) {
  let dropped = 0;
  server.prependListener('connection', (/** @type {import('node:net').Socket} */ socket) => {
    if (dropped >= n) return;
    dropped++;
    socket.resetAndDestroy();
  });
  return {
    get dropped() {
      return dropped;
    },
  };
}

/**
 * A stand-in Storybook: `/index.json` lists `stories`; `/iframe.html?id=` renders a block, or
 * Storybook's error display for an id containing "broken". The preview object answers what
 * pxsig reads: `storyStoreValue.loadStory` (parameters) and `currentRender` (render finished).
 * `drop`: reset the first `drop` connections (dropFirst). `requests`: every request's path and query.
 * `onRequest`: called with each request's path before it is answered.
 * @param {IndexStory[]} stories
 * @param {{ drop?: number, onRequest?: (path: string) => void }} [opts]
 */
export async function fakeStorybook(stories, { drop = 0, onRequest } = {}) {
  /** @type {string[]} */
  const requests = [];
  /** @param {string} id */
  const page = (id) => {
    const broken = id.includes('broken');
    return `<!doctype html><html><head><style>body{margin:0;background:#fff}#storybook-root>div{inline-size:96px;block-size:64px;background:#2a4a7a}</style></head>
<body class="${broken ? 'sb-show-errordisplay' : 'sb-show-main'}"><div id="storybook-root">${broken ? '' : '<div></div>'}</div><pre id="error-message">${broken ? 'Story threw: boom' : ''}</pre>
<script>window.__STORYBOOK_PREVIEW__ = { storeInitializationPromise: Promise.resolve(), currentRender: { id: ${JSON.stringify(id)}, phase: 'finished' },
  storyStoreValue: { loadStory: async ({ storyId }) => { if (storyId.includes('unreadable')) throw new Error('loadStory threw'); return { parameters: { pxsig: {} }, tags: [], playFunction: null }; } } };</script></body></html>`;
  };
  const server = createServer((req, res) => {
    // One request per connection. A kept-alive socket can be reused by pxsig's fetch at the moment
    // this server closes it as idle, and the request then fails with ECONNRESET (seen on a loaded
    // Windows runner). Storybook's own server is not under test here.
    res.setHeader('connection', 'close');
    // A request to an http server always has a url.
    const u = new URL(/** @type {string} */ (req.url), 'http://x');
    requests.push(`${u.pathname}${u.search}`);
    onRequest?.(u.pathname);
    if (u.pathname === '/index.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(
        JSON.stringify({
          v: 5,
          entries: Object.fromEntries(
            stories.map((s) => [
              s.id,
              {
                type: 'story',
                id: s.id,
                title: s.title,
                name: s.name,
                importPath: `./${s.importPath}`,
                tags: [],
              },
            ])
          ),
        })
      );
    }
    if (u.pathname === '/iframe.html') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(page(u.searchParams.get('id') ?? ''));
    }
    res.writeHead(404).end();
  });
  dropFirst(server, drop);
  await /** @type {Promise<void>} */ (new Promise((ok) => server.listen(0, '127.0.0.1', ok)));
  // Listening on TCP: the address is an AddressInfo.
  return {
    url: `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`,
    requests,
    close: () => server.close(),
  };
}

/**
 * Start `pxsig serve` on a fixture; `storybook` overrides the config's storybook.url, `bin` the
 * engine binary, `args` adds flags (`--watch`), `dashboard` serves a stand-in dashboard build
 * (guard-helpers.mjs), and `env` is laid over the fixture's environment.
 * @param {{ repo: string, env?: NodeJS.ProcessEnv }} f a fixture, or a project folder of its own
 * @param {{ storybook?: string, bin?: string, args?: string[], dashboard?: boolean, env?: NodeJS.ProcessEnv }} [opts]
 */
export async function serve(
  f,
  { storybook, bin = rustBin, args = [], dashboard = false, env = {} } = {}
) {
  if (storybook) {
    const cfgPath = join(f.repo, 'pxsig.config.json');
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
    writeFileSync(cfgPath, JSON.stringify({ ...cfg, storybook: { url: storybook } }, null, 2));
  }
  const server = await startServer({
    cwd: f.repo,
    env: {
      ...(f.env ?? testEnv(testHome)),
      PXSIG_BIN: bin,
      PXSIG_WORKSPACE: '',
      ...(dashboard ? { PXSIG_DASHBOARD_DIR: dashboardDir() } : {}),
      ...env,
    },
    args,
  });
  const { url, port, log } = server;
  // As the dashboard posts: with the server's token (`headers` adds or overrides, e.g. no token).
  /**
   * @param {string} action
   * @param {unknown} body
   * @param {Record<string, string>} [headers]
   */
  const post = async (action, body, headers = {}) => {
    const r = await fetch(`${url}/__pxsig/${action}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        // The server wrote its token before it printed its URL.
        'x-pxsig-token': /** @type {string} */ (readToken(f.repo, url)),
        ...headers,
      },
      body: JSON.stringify(body),
    });
    // The server answers JSON (docs/server.md).
    return { status: r.status, body: /** @type {PostAnswer} */ (await r.json()) };
  };
  // A status request that fails says why (the socket error, whether the server is still running)
  // and what the server logged, not only undici's "fetch failed".
  const unreachable = (/** @type {unknown} */ e) => {
    const { proc } = server;
    const state =
      proc.exitCode === null && proc.signalCode === null
        ? 'still running'
        : `exited (${proc.exitCode ?? proc.signalCode})`;
    throw new Error(
      `GET /__pxsig/status failed (${errorCode(e) || String(e)}); the server is ${state}:\n${log()}`,
      { cause: e }
    );
  };
  const idle = async () => {
    for (let i = 0; i < 600; i++) {
      // GET /__pxsig/status answers JSON (docs/server.md).
      const s = /** @type {{ running?: unknown, queued?: unknown, repairing?: unknown }} */ (
        await (await fetch(`${url}/__pxsig/status`).catch((e) => unreachable(e))).json()
      );
      if (!s.running && !s.queued && !s.repairing) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`the queue did not drain:\n${log()}`);
  };
  return { url, port, post, idle, log, stop: () => server.stop() };
}

/** @param {Fixture} f */
export const rowsOf = (f) =>
  JSON.parse(readFileSync(join(f.px, 'reports', 'check.json'), 'utf8')).rows;
