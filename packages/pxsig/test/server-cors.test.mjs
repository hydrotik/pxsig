/**
 * server-cors.test.mjs — what a project's Storybook may read from `pxsig serve` (serve/http.mjs):
 * CORS headers on the addon's routes only, and an event stream without the reviewers' reasons.
 *
 *   node --test packages/pxsig/test/server-cors.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cors, CORS_ROUTES, forOtherOrigin } from '../src/serve/http.mjs';

/** @import { IncomingMessage, ServerResponse } from 'node:http' */

const STORYBOOK = 'http://localhost:6006';

/**
 * The CORS headers `cors` sets for a request from `origin` to `path`.
 * @param {string} origin
 * @param {string} path
 */
function headersFor(origin, path) {
  /** @type {Record<string, string>} */
  const set = {};
  const req = /** @type {IncomingMessage} */ (/** @type {unknown} */ ({ headers: { origin } }));
  const res = /** @type {ServerResponse} */ (
    /** @type {unknown} */ ({
      setHeader: (/** @type {string} */ k, /** @type {string} */ v) => (set[k] = v),
    })
  );
  cors(new Set([STORYBOOK]), req, res, path);
  return set;
}

test("CORS answers a project's Storybook on the addon's routes only", () => {
  assert.deepEqual([...CORS_ROUTES], ['/__pxsig/status', '/__pxsig/events', '/__pxsig/check']);
  for (const path of CORS_ROUTES)
    assert.equal(headersFor(STORYBOOK, path)['access-control-allow-origin'], STORYBOOK, path);
  for (const path of [
    '/__pxsig/data',
    '/__pxsig/repair',
    '/__pxsig/reject',
    '/p/x/a.png',
    '/report/',
  ])
    assert.deepEqual(headersFor(STORYBOOK, path), {}, path);
  assert.deepEqual(headersFor('http://elsewhere.test', '/__pxsig/status'), {});
});

test("another origin's events: no rejection, a review as its project and id, others as they are", () => {
  const record = { note: 'too tight', notes: [{ note: 'too tight' }] };
  assert.equal(forOtherOrigin('rejection', { project: 'p', id: 'a--b', record }), null);
  assert.deepEqual(
    forOtherOrigin('review', {
      project: 'p',
      id: 'a--b',
      entry: { state: 'rejected', note: 'too tight' },
      row: { id: 'a--b' },
    }),
    { project: 'p', id: 'a--b' }
  );
  const check = { project: 'p', state: 'running' };
  assert.equal(forOtherOrigin('check', check), check);
});
