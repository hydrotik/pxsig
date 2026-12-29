/**
 * serve/pages.mjs — what the server serves besides its API: a project's renders, diffs and
 * baselines (`/p/<project>/…`), and the dashboard (`/report/…`) with its inline data removed.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { encodeBody, sendAsIs } from '../lib/encode.mjs';
import { pageHeaders, refuseRead } from '../lib/guard.mjs';
import { machinePath } from '../lib/machine.mjs';
import { entryPathProblem } from '../lib/manifest-read.mjs';
import { readHeader, readImage } from '../lib/psig.mjs';
import { dashboardPageDir } from '../report.mjs';
import { inside, json, sendFile, TYPES } from './http.mjs';
import { entryIn } from './suites.mjs';
/** @import { IncomingMessage, ServerResponse } from 'node:http' */
/** @import { ServeContext } from '../types/serve.js' */

/**
 * The policy on every file served under `/p/<project>/…`: a store file runs no script and loads
 * only the server's images and its own inline styles, as the engine's diff pages need.
 */
export const STORE_CSP =
  "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'";

/**
 * /p/<project>/… : a project's renders, diffs, baseline images (out of the .psig) and headers.
 * @param {ServeContext} srv
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 * @param {string} name
 * @param {string} rest
 */
export function projectFile(srv, req, res, name, rest) {
  // Never encoded: the dashboard shows each file's Content-Length as its size (lib/encode.mjs).
  sendAsIs(res);
  res.setHeader('content-security-policy', STORE_CSP);
  const S = srv.states.get(name);
  if (!S) return json(res, 404, { error: `no project "${name}"` });
  const { P } = S;
  // An entry of the project's manifest or a suite's (serve/suites.mjs), its id and sig checked
  // again before its baseline is read: a symbolic link made since the manifest was read could
  // lead it out of the workspace, the store and srcRoot.
  /** @param {string} id */
  const entryOf = (id) => {
    const e = entryIn(S, id);
    return e && !entryPathProblem(P, e) ? e : undefined;
  };
  let m = rest.match(/^renders\/base\/(.+)\.png$/);
  if (m) {
    const e = entryOf(m[1]);
    const img = e && readImage(resolve(P.workspaceRoot, e.sig));
    if (!img) return json(res, 404, { error: 'no baseline image' });
    res.writeHead(200, {
      'content-type': 'image/png',
      'content-length': img.length,
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
    });
    return res.end(req.method === 'HEAD' ? undefined : img);
  }
  m = rest.match(/^sig\/(.+)$/);
  if (m) {
    const e = entryOf(m[1]);
    const h = e && readHeader(resolve(P.workspaceRoot, e.sig));
    return h ? json(res, 200, h) : json(res, 404, { error: 'no baseline' });
  }
  // reports/rejected/: the rejection packets (lib/rejections/packet.mjs), which hold the reasons.
  const roots = {
    'renders/': join(P.store.root, 'renders'),
    'diffs/': P.store.diffs,
    'reports/rejected/': join(P.store.reports, 'rejected'),
  };
  for (const [prefix, root] of Object.entries(roots)) {
    if (!rest.startsWith(prefix)) continue;
    if (prefix === 'reports/rejected/' && !sameOrigin(req, res))
      return json(res, 403, { error: 'rejection packets are served to the dashboard only' });
    const file = resolve(root, rest.slice(prefix.length));
    if (!inside(root, file) || !existsSync(file) || statSync(file).isDirectory())
      return json(res, 404, { error: 'not found' });
    return sendFile(req, res, file);
  }
  return json(res, 404, { error: 'not found' });
}

/**
 * A packet is the reviewer's own words: never to another origin (a Storybook's, which CORS lets
 * read the API). Drops the CORS header `cors` set, and refuses a request a browser marks as from
 * another site or origin: lib/guard.mjs `refuseRead` with no Storybook let through.
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 */
function sameOrigin(req, res) {
  res.removeHeader('access-control-allow-origin');
  return !refuseRead({
    action: '',
    headers: req.headers,
    ownOrigin: `http://${req.headers.host}`,
    allowedOrigins: new Set(),
  });
}

/**
 * /report/… : the dashboard page's files (classic/); its index.html without the data a static build
 * inlined.
 * @param {ServeContext} srv
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 * @param {string} path the decoded path, `/report` or under `/report/`
 */
export function reportFile(srv, req, res, path) {
  // The build's page folder: its classic build (classic/), else the folder itself.
  const root = dashboardPageDir(srv.dashboardDir);
  let file = resolve(root, `.${path.slice('/report'.length) || '/'}`);
  if (!inside(root, file)) return json(res, 403, { error: 'outside root' });
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file))
    return json(res, 404, {
      error: existsSync(srv.dashboardDir)
        ? 'not found'
        : `the dashboard is not built (${machinePath(srv.dashboardDir, { root: srv.ws.root })})`,
    });
  if (file === join(root, 'index.html')) {
    // Served pages fetch live data: drop whatever a static build inlined.
    const html = readFileSync(file, 'utf8').replace(
      /<script id="pxsig-data">[\s\S]*?<\/script>/,
      ''
    );
    // gzipped when the request takes it and the page is large enough (lib/encode.mjs).
    const gz = encodeBody(req, res, html, TYPES['.html']);
    // No token is ever in the page: decisions carry the dashboard link's cookie instead.
    res.writeHead(200, {
      'content-type': TYPES['.html'],
      'cache-control': 'no-store',
      ...pageHeaders(srv.allowedOrigins),
    });
    return res.end(gz ?? html);
  }
  return sendFile(req, res, file);
}
