/**
 * The small decide window's messages (src/link.ts): in a frame (the Storybook panel) every decision
 * goes through a window of the server's own, which posts what its opener sends with the dashboard
 * link's cookie. Each side takes a message only from the other window, on its own origin, and
 * sends to its own origin only. In process, with stand-ins for the two windows.
 */
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { decide, fromPeer, isDecision, runDecideWindow } from '../src/link.ts';

const ORIGIN = 'http://127.0.0.1:6070';
const OTHER = 'http://127.0.0.1:6006';

/** A window stand-in: what is posted to it, and its message listeners. */
function fakeWindow() {
  /** @type {Set<(e: any) => unknown>} */
  const listeners = new Set();
  /** @type {[unknown, string][]} */
  const posted = [];
  return {
    posted,
    closed: false,
    postMessage(/** @type {unknown} */ data, /** @type {string} */ target) {
      posted.push([data, target]);
    },
    addEventListener(/** @type {string} */ _t, /** @type {(e: any) => unknown} */ f) {
      listeners.add(f);
    },
    removeEventListener(/** @type {string} */ _t, /** @type {(e: any) => unknown} */ f) {
      listeners.delete(f);
    },
    /** @param {{ origin: string, source: unknown, data: unknown }} e */
    async receive(e) {
      for (const f of Array.from(listeners)) await f(e);
    },
    close() {
      this.closed = true;
    },
  };
}

const saved = { window: globalThis.window, location: globalThis.location, fetch: globalThis.fetch };
afterEach(() => Object.assign(globalThis, saved));

test('fromPeer: the expected window, on this origin, only', () => {
  const peer = /** @type {any} */ ({});
  const other = /** @type {any} */ ({});
  assert.equal(fromPeer({ origin: ORIGIN, source: peer }, peer, ORIGIN), true);
  assert.equal(fromPeer({ origin: OTHER, source: peer }, peer, ORIGIN), false, 'another origin');
  assert.equal(fromPeer({ origin: ORIGIN, source: other }, peer, ORIGIN), false, 'another window');
  assert.equal(fromPeer({ origin: ORIGIN, source: null }, null, ORIGIN), false, 'no window');
  const data = { type: 'pxsig-decide' };
  assert.equal(isDecision({ origin: ORIGIN, source: peer, data }, peer, ORIGIN), true);
  for (const d of [{ type: 'pxsig-decide-ready' }, {}, null, undefined])
    assert.equal(isDecision({ origin: ORIGIN, source: peer, data: d }, peer, ORIGIN), false);
  assert.equal(isDecision({ origin: OTHER, source: peer, data }, peer, ORIGIN), false);
  assert.equal(isDecision({ origin: ORIGIN, source: other, data }, peer, ORIGIN), false);
});

test('the decide window posts only a decision its opener sent from this origin, and answers it there', async () => {
  const opener = fakeWindow();
  const self = Object.assign(fakeWindow(), { opener });
  /** @type {[string, RequestInit][]} */
  const fetched = [];
  Object.assign(globalThis, {
    window: self,
    location: { origin: ORIGIN, pathname: '/report/' },
    fetch: async (/** @type {string} */ url, /** @type {RequestInit} */ init) => {
      fetched.push([url, init]);
      return new Response('{"ok":true}', { status: 200 });
    },
  });
  /** @type {string[]} */
  const states = [];
  runDecideWindow((s) => void states.push(s));
  assert.deepEqual(
    opener.posted,
    [[{ type: 'pxsig-decide-ready' }, ORIGIN]],
    'ready, to this origin'
  );
  const msg = { type: 'pxsig-decide', id: 'x', path: '/__pxsig/approve', body: '{"id":"a--b"}' };
  // Another origin, another window, another type: nothing posted.
  await self.receive({ origin: OTHER, source: opener, data: msg });
  await self.receive({ origin: ORIGIN, source: fakeWindow(), data: msg });
  await self.receive({ origin: ORIGIN, source: opener, data: { ...msg, type: 'other' } });
  assert.equal(fetched.length, 0);
  await self.receive({ origin: ORIGIN, source: opener, data: msg });
  assert.deepEqual(
    fetched.map(([u, i]) => [u, i.method, i.body]),
    [['/__pxsig/approve', 'POST', '{"id":"a--b"}']]
  );
  assert.deepEqual(opener.posted[1], [
    { type: 'pxsig-decide-result', id: 'x', result: { ok: true, status: 200, body: { ok: true } } },
    ORIGIN,
  ]);
  assert.equal(self.closed, true);
  // One decision per window: a second message posts nothing.
  await self.receive({ origin: ORIGIN, source: opener, data: msg });
  assert.equal(fetched.length, 1);
});

test('in a frame, the panel sends the decision to the window it opened, on this origin, and takes only its answer', async (t) => {
  // The panel's two-minute wait for the window: never a real timer.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const popup = fakeWindow();
  const self = Object.assign(fakeWindow(), {
    top: {},
    self: {},
    open: () => popup,
  });
  Object.assign(globalThis, { window: self, location: { origin: ORIGIN, pathname: '/report/' } });
  const answer = decide('/__pxsig/reject', '{"id":"a--b"}');
  await new Promise((r) => setImmediate(r));
  const ready = { type: 'pxsig-decide-ready' };
  await self.receive({ origin: OTHER, source: popup, data: ready });
  await self.receive({ origin: ORIGIN, source: fakeWindow(), data: ready });
  assert.equal(popup.posted.length, 0, 'only the window it opened, on this origin');
  await self.receive({ origin: ORIGIN, source: popup, data: ready });
  assert.equal(popup.posted.length, 1);
  const [sent, target] = /** @type {[any, string]} */ (popup.posted[0]);
  assert.equal(target, ORIGIN);
  assert.deepEqual(
    { type: sent.type, path: sent.path, body: sent.body },
    { type: 'pxsig-decide', path: '/__pxsig/reject', body: '{"id":"a--b"}' }
  );
  const result = (/** @type {Record<string, unknown>} */ body) => ({
    type: 'pxsig-decide-result',
    id: sent.id,
    result: { ok: true, status: 200, body },
  });
  // A result from another window or origin is ignored; the popup's own resolves the decision.
  await self.receive({ origin: OTHER, source: popup, data: result({ forged: true }) });
  await self.receive({ origin: ORIGIN, source: fakeWindow(), data: result({ forged: true }) });
  await self.receive({ origin: ORIGIN, source: popup, data: result({ ok: true }) });
  assert.deepEqual(await answer, { ok: true });
});
