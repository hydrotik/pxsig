/**
 * The served page's connection to the server, in process (src/data/connection.ts, check.ts,
 * link.ts, react.ts): the event stream coming back after a drop fetches the data again and asks the
 * status again; a check whose end was missed stops showing as running; and a run refused for want
 * of the dashboard link turns the page read only, as a refused decision does. The browser globals
 * these modules read (location, window, fetch) are stand-ins set before they load.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { connect } from '../src/data/connection.ts';

/** `/__pxsig/<path>` answers: [status, body]. */
const answers = new Map();
const win = /** @type {any} */ ({ addEventListener() {} });
win.top = win.self = win;
Object.assign(globalThis, {
  window: win,
  location: { protocol: 'http:', hash: '', search: '', pathname: '/report/' },
  fetch: async (/** @type {string} */ path) => {
    const [status, body] = answers.get(path) ?? [404, { error: 'not found' }];
    return new Response(JSON.stringify(body), { status });
  },
});

const tick = () => new Promise((ok) => setTimeout(ok, 0));

/** A hook's value, read the way a component reads it. @param {() => unknown} hook */
const probe = (hook) => {
  let seen;
  renderToString(
    React.createElement(() => {
      seen = hook();
      return null;
    })
  );
  return /** @type {any} */ (seen);
};

/** An EventSource the test sends events on. */
class Stream extends EventTarget {
  /** @type {((e: Event) => void) | null} */
  onerror = null;
  close() {}
  /** @param {string} name @param {object} [body] */
  send(name, body = {}) {
    this.dispatchEvent(new MessageEvent(name, { data: JSON.stringify(body) }));
  }
}

test('the event stream back after a drop fetches the data again and says so', async () => {
  const es = new Stream();
  let fetched = 0;
  let reconnected = 0;
  /** @type {string[]} */
  const shown = [];
  /** @type {boolean[]} */
  const live = [];
  const stop = connect({
    initial: null,
    fetchData: async () => /** @type {any} */ ({ generatedAt: String(++fetched) }),
    events: () => es,
    project: () => 'demo',
    setData: (d) => shown.push(d.generatedAt),
    setError: () => {},
    setLive: (l) => live.push(l),
    check() {},
    react() {},
    reconnected: () => reconnected++,
  });
  es.send('hello');
  await tick();
  assert.deepEqual(shown, ['1'], 'the first hello: the first fetch only');
  assert.equal(reconnected, 0);
  es.onerror?.(new Event('error'));
  es.send('hello');
  await tick();
  assert.deepEqual(live, [true, false, true]);
  assert.deepEqual(shown, ['1', '2'], 'fetched again');
  assert.equal(reconnected, 1);
  stop();
});

test('with no check running on the server, a run whose end was missed stops showing', async () => {
  const { checkEventsNoted, noteCheck, noteNoCheckRunning, useCheckActivity } =
    await import('../src/data/check.ts');
  noteCheck({ state: 'error', error: 'Storybook is down' });
  noteCheck({ state: 'running', ids: ['a', 'b'], renders: true });
  assert.deepEqual(probe(useCheckActivity).running, ['a', 'b']);
  noteNoCheckRunning(checkEventsNoted());
  const after = probe(useCheckActivity);
  assert.equal(after.running, null);
  assert.equal(after.renders, false);
  assert.deepEqual(after.error, { message: 'Storybook is down', setup: false }, 'kept');
  // A run that started while the status was asked: the status is older news, and the run shows.
  const asked = checkEventsNoted();
  noteCheck({ state: 'running', ids: ['c'] });
  noteNoCheckRunning(asked);
  assert.deepEqual(probe(useCheckActivity).running, ['c']);
});

test('a run refused for want of the dashboard link turns the page read only', async () => {
  answers.set('/__pxsig/status', [
    200,
    { approving: { allowed: true, folder: 'app', command: 'pxsig serve --link' }, running: false },
  ]);
  const { NEEDS_LINK_CODE, NeedsLinkError, refreshStatus, useApproving } =
    await import('../src/link.ts');
  const { measureRenders } = await import('../src/data/react.ts');
  assert.equal((await refreshStatus())?.running, false);
  assert.equal(probe(useApproving)?.allowed, true);
  answers.set('/__pxsig/check', [
    403,
    { error: 'needs the dashboard link', code: NEEDS_LINK_CODE },
  ]);
  await assert.rejects(measureRenders(['a']), NeedsLinkError);
  assert.equal(probe(useApproving)?.allowed, false, 'no longer "Can approve"');
});
