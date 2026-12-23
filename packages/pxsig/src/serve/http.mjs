/**
 * serve/http.mjs — the server's HTTP helpers: content types, errors that carry a status, JSON
 * answers, request bodies, files, and the CORS headers for a project's Storybook.
 */
import { createReadStream, statSync } from 'node:fs';
import { extname, sep } from 'node:path';
import { compressible, encodeBody, encodeFile, varyEncoding } from '../lib/encode.mjs';
/** @import { IncomingMessage, ServerResponse } from 'node:http' */
/** @import { HttpError, RequestBody } from '../types/t5.js' */

/** @type {Record<string, string>} */
export const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.log': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};
/**
 * @param {number} status
 * @param {string} message
 * @returns {HttpError}
 */
export const httpError = (status, message) => Object.assign(new Error(message), { status });
/**
 * The routes a project's Storybook (the addon, storybook-addon/manager.mjs and panel-store.mjs)
 * reads or posts to from its own origin: the statuses, the event stream and a check. No other
 * route answers another origin with CORS headers, so a Storybook page cannot read the decisions'
 * reasons (`/__pxsig/data`) or anything else.
 */
export const CORS_ROUTES = new Set(['/__pxsig/status', '/__pxsig/events', '/__pxsig/check']);

/**
 * CORS headers for a project's Storybook, on `CORS_ROUTES` only.
 * @param {Set<string>} allowedOrigins
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 * @param {string} path the request's decoded path
 */
export const cors = (allowedOrigins, req, res, path) => {
  const o = req.headers.origin;
  if (o && allowedOrigins.has(o) && CORS_ROUTES.has(path)) {
    res.setHeader('access-control-allow-origin', o);
    res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
    // Never x-pxsig-token: another origin cannot send a decision.
    res.setHeader('access-control-allow-headers', 'content-type');
    res.setHeader('vary', 'origin');
  }
};

/**
 * The event stream's subscribers on another origin (a Storybook's addon, which listens for the
 * event names only): they get no reasons.
 * @type {WeakSet<ServerResponse>}
 */
export const otherOrigin = new WeakSet();

/**
 * An event as another origin's subscriber gets it: no `rejection` (its record holds the reasons),
 * and a `review` with its project and id only (its entry may hold a note). Null: not sent.
 * @param {string} event
 * @param {Record<string, unknown>} data
 * @returns {Record<string, unknown> | null}
 */
export const forOtherOrigin = (event, data) =>
  event === 'rejection' ? null : event === 'review' ? { project: data.project, id: data.id } : data;
/**
 * @param {ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 */
export const json = (res, status, body) => {
  const text = JSON.stringify(body);
  // gzipped when the request takes it (lib/encode.mjs); never kept.
  const gz = encodeBody(res.req, res, text, TYPES['.json']);
  res.writeHead(status, {
    'content-type': TYPES['.json'],
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(gz ?? text);
};
/** The largest request body read, in bytes: a longer one is answered 413. */
export const MAX_BODY = 1e6;
/**
 * The request's JSON body (`{}` when empty), decoded as UTF-8 once it has all arrived. A body that
 * does not parse rejects with status 400; one longer than `MAX_BODY` with 413, and the rest of it
 * is dropped as it arrives.
 * @param {IncomingMessage} req
 * @returns {Promise<RequestBody>}
 */
export const readBody = (req) =>
  new Promise((ok, fail) => {
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    const onData = (/** @type {Buffer} */ c) => {
      size += c.length;
      if (size <= MAX_BODY) return void chunks.push(c);
      // The rest is read and dropped.
      req.off('data', onData);
      fail(httpError(413, 'request body too large'));
    };
    req.on('data', onData);
    req.on('error', fail);
    req.on('end', () => {
      if (size > MAX_BODY) return;
      const s = Buffer.concat(chunks).toString('utf8');
      try {
        // Whatever the client sent: every key is checked where it is read.
        ok(s ? /** @type {RequestBody} */ (JSON.parse(s)) : {});
      } catch (e) {
        // JSON.parse throws a SyntaxError.
        fail(Object.assign(/** @type {SyntaxError} */ (e), { status: 400 }));
      }
    });
  });
/**
 * A file, revalidated on every use (`no-cache`): a request whose If-None-Match names its ETag, or
 * (without one) whose If-Modified-Since is not older than it, gets 304 and no body, with the same
 * headers a 200 has bar the length. The ETag is weak: its size and modification time, no hashing.
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 * @param {string} file
 */
export const sendFile = (req, res, file) => {
  const st = statSync(file);
  const type = TYPES[extname(file)];
  const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
  const headers = {
    'cache-control': 'no-cache',
    etag,
    'last-modified': st.mtime.toUTCString(),
    'x-content-type-options': 'nosniff',
  };
  if (notModified(req, etag, st.mtime)) {
    // A 304 says the same Vary its 200 would.
    if (compressible(type)) varyEncoding(res);
    res.writeHead(304, headers);
    return res.end();
  }
  // gzipped when the request takes it, kept per path and mtime (lib/encode.mjs).
  const gz = encodeFile(req, res, file, st, type);
  res.writeHead(200, {
    'content-type': type ?? 'application/octet-stream',
    'content-length': gz ? gz.length : st.size,
    ...headers,
  });
  if (req.method === 'HEAD') return res.end();
  if (gz) return res.end(gz);
  createReadStream(file).pipe(res);
};
/**
 * Whether a GET or HEAD's validators match the file (RFC 9110 §13.1: If-None-Match, when sent,
 * decides alone; If-Modified-Since is compared in whole seconds, as Last-Modified is written).
 * @param {IncomingMessage} req
 * @param {string} etag
 * @param {Date} mtime
 */
export const notModified = (req, etag, mtime) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const inm = req.headers['if-none-match'];
  if (inm != null) {
    const bare = (/** @type {string} */ t) => t.trim().replace(/^W\//, '');
    return inm.trim() === '*' || inm.split(',').some((t) => bare(t) === bare(etag));
  }
  const ims = Date.parse(req.headers['if-modified-since'] ?? '');
  return Number.isFinite(ims) && Math.floor(mtime.getTime() / 1000) * 1000 <= ims;
};
/**
 * @param {string} root
 * @param {string} file
 */
export const inside = (root, file) => file === root || file.startsWith(root + sep);
