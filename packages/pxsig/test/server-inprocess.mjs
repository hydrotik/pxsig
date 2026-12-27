/**
 * server-inprocess.mjs — `pxsig serve` imported rather than spawned: createPxsigServer
 * (src/serve/create.mjs) on a fixture, on a free port (`port: 0`), started with its first project's
 * startup integrity pass done, and the requests the tests make to it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { linkCookie } from '../src/lib/guard.mjs';
import { findWorkspace } from '../src/lib/workspace.mjs';
import { createPxsigServer } from '../src/serve/create.mjs';
import { raw } from './guard-helpers.mjs';
import { noChildLeft } from './leftover.mjs';

/**
 * Start the server on `f`. `post` sends `headers` as given (none: a script); `cli` and `mcp` are
 * the server's tokens, `dashboard` a page opened with the dashboard link (the cookie its ticket
 * was traded for), `browser` the same page without it. `stop` also waits for every child process
 * to be gone (test/leftover.mjs).
 * @param {ReturnType<typeof import('./fixture.mjs').fixture>} f
 */
export async function startInProcess(f) {
  const app = createPxsigServer({
    ws: findWorkspace({ cwd: f.repo }),
    flags: {},
    port: 0,
    open: false,
  });
  const { srv } = app;
  try {
    await app.start();
    await [...srv.states.values()][0].integrityDone;
  } catch (e) {
    await app.stop();
    throw e;
  }
  const S = [...srv.states.values()][0];
  const port = Number(new URL(/** @type {string} */ (srv.url)).port);
  const own = `http://127.0.0.1:${port}`;
  const browser = { origin: own, 'sec-fetch-site': 'same-origin' };
  return {
    app,
    srv,
    S,
    port,
    /**
     * @param {string} action
     * @param {unknown} body
     * @param {Record<string, string>} [headers]
     */
    post: (action, body, headers = {}) =>
      raw(port, { method: 'POST', path: `/__pxsig/${action}`, headers, body }),
    /** @param {string} name a file in the store */
    read: (name) => JSON.parse(readFileSync(join(f.px, name), 'utf8')),
    cli: { 'x-pxsig-token': /** @type {string} */ (srv.tokens.cli) },
    mcp: { 'x-pxsig-token': /** @type {string} */ (srv.tokens.mcp) },
    dashboard: { ...browser, cookie: `${linkCookie(port)}=${srv.links.redeem(srv.links.mint())}` },
    browser,
    stop: async () => {
      await app.stop();
      await noChildLeft('the server stopped');
    },
  };
}
