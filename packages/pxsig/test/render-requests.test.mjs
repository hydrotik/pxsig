/**
 * render-requests.test.mjs — what a render's page did, beside its image (lib/capture/render.mjs): a
 * render whose Storybook preview never starts names the requests that failed, and every render
 * carries what its page said at runtime (lib/capture/runtime.mjs): an error fails the runtime gate,
 * a warning is an alert. Real Chromium; skipped without.
 *
 *   node --test packages/pxsig/test/render-requests.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { tempDir } from './fixture.mjs';
import { needs } from './server-helpers.mjs';
import { renderOn, standIn } from './text-helpers.mjs';
import { buildRow } from '../src/lib/rows.mjs';
import { checkFindings, outcome, resolveEnforcement } from '../src/lib/enforcement.mjs';
import { proj } from './enforcement-helpers.mjs';

test(
  'the Storybook preview did not start: the entry names the request that failed',
  { skip: needs },
  async (t) => {
    // The preview's module is on a port Chromium refuses (9), so its request fails and the preview
    // object is never set.
    const server = createServer((req, res) => {
      res.setHeader('connection', 'close');
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(
        '<!doctype html><div id="storybook-root"></div><script type="module" src="http://127.0.0.1:9/assets/iframe.js"></script>'
      );
    });
    await /** @type {Promise<void>} */ (new Promise((ok) => server.listen(0, '127.0.0.1', ok)));
    const pw = await import('playwright');
    const browser = await pw.chromium.launch();
    t.after(async () => {
      await browser.close();
      server.close();
    });
    const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
    const [r] = await renderOn(
      browser,
      `http://127.0.0.1:${port}`,
      [{ id: 'a--b' }],
      tempDir('render-req', t)
    );
    assert.match(
      r.error ?? '',
      /^storybook-error: the Storybook preview did not start \(request failed: \/assets\/iframe\.js net::ERR_[A-Z_]+\)$/
    );
  }
);

test(
  'a story that throws, rejects and calls console.error renders, and fails the runtime gate',
  { skip: needs },
  async (t) => {
    const sb = await standIn({
      'a--throws':
        '<b>ok</b><script>console.error("Warning: %s failed", "Card");' +
        'Promise.reject(new Error("nope"));' +
        'throw new Error("boom in /Users/some one/app/src/Card.tsx?token=abc");</script>',
    });
    const pw = await import('playwright');
    const browser = await pw.chromium.launch();
    t.after(async () => {
      await browser.close();
      sb.close();
    });
    const [r] = await renderOn(browser, sb.url, [{ id: 'a--throws' }], tempDir('runtime-err', t));
    assert.equal(r.error, undefined, 'the story still rendered');
    assert.ok(r.png);
    const errors = (r.runtime?.errors ?? []).map((m) => `${m.source}: ${m.message}`).sort();
    assert.deepEqual(errors, [
      'console: Warning: Card failed',
      'exception: Error: boom in Card.tsx',
      'rejection: Error: nope',
    ]);
    // The pixels pass; the error alone fails the check (exit 1).
    const row = buildRow(
      { id: 'a--throws' },
      { id: 'a--throws', pass: true, metrics: { ssim: 1 }, color: null },
      r,
      null,
      {},
      null
    );
    assert.equal(row.pass, true);
    assert.equal(
      outcome(resolveEnforcement(proj(undefined), { env: {} }), checkFindings([row])).exit,
      1
    );
  }
);

test(
  'a story that only warns (console.warn, a long task) is an alert: the runtime gate passes',
  { skip: needs },
  async (t) => {
    const sb = await standIn({
      'a--warns':
        '<b>ok</b><script>console.warn("deprecated prop");' +
        // React 19's own format string: a development warning, so a warning.
        'console.error(\'Each child in a list should have a unique "key" prop.%s%s See https://react.dev/link/warning-keys for more information.\', "", "");' +
        'setTimeout(() => { const t = performance.now(); while (performance.now() - t < 120); }, 20);</script>',
      'a--quiet': '<b>ok</b>',
    });
    const pw = await import('playwright');
    const browser = await pw.chromium.launch();
    t.after(async () => {
      await browser.close();
      sb.close();
    });
    const [warn, quiet] = await renderOn(
      browser,
      sb.url,
      [{ id: 'a--warns' }, { id: 'a--quiet' }],
      tempDir('runtime-warn', t)
    );
    assert.deepEqual(warn.runtime?.errors, []);
    assert.deepEqual(warn.runtime?.warnings, [
      { source: 'console', message: 'deprecated prop' },
      {
        source: 'react',
        message:
          'Each child in a list should have a unique "key" prop. See warning-keys for more information.',
      },
    ]);
    assert.ok((warn.runtime?.longTasks?.count ?? 0) >= 1, JSON.stringify(warn.runtime));
    assert.ok((warn.runtime?.longTasks?.longestMs ?? 0) >= 100);
    assert.equal(quiet.runtime, undefined, 'a page that said nothing has no runtime');
    const row = buildRow(
      { id: 'a--warns' },
      { id: 'a--warns', pass: true, metrics: { ssim: 1 }, color: null },
      warn,
      null,
      {},
      null
    );
    assert.equal(
      outcome(resolveEnforcement(proj(undefined), { env: {} }), checkFindings([row])).exit,
      0
    );
  }
);

// Two stories of one file, rendered on one page: the second is a switch in the loaded preview,
// which speaks Storybook's channel as its preview does: `setCurrentStory` in; the last story torn
// down, then `storyChanged`, the next story mounted, `storyRendered`.
const SWITCHING = `<script>
const root = document.getElementById('storybook-root');
const listeners = {};
const fire = (e, id) => (listeners[e] ?? []).slice().forEach((f) => f(id));
let teardown = () => {};
const STORIES = {
  'a--leaves': () => {
    root.innerHTML = '<b>leaves</b>';
    return () => {
      console.error('unmount failed in Leaves');
      setTimeout(() => console.warn('a timer Leaves left'), 0);
    };
  },
  'a--next': () => {
    root.innerHTML = '<b>next</b>';
    return () => {};
  },
};
const mount = (id) => {
  teardown();
  if (pv.currentRender) fire('storyChanged', id);
  teardown = STORIES[id]();
  pv.currentRender = { id, phase: 'finished' };
  fire('storyRendered', id);
};
const pv = (window.__STORYBOOK_PREVIEW__ = {
  currentRender: null,
  channel: {
    on: (e, f) => (listeners[e] ??= []).push(f),
    off: (e, f) => (listeners[e] = (listeners[e] ?? []).filter((g) => g !== f)),
    emit: (e, p) => {
      if (e === 'setCurrentStory') setTimeout(() => mount(p.storyId), 20);
    },
  },
});
mount(new URLSearchParams(location.search).get('id'));
</script>`;

test(
  'a story switch: what the last story logs while it is torn down is its own; a timer it left that fires later is the next story’s',
  { skip: needs },
  async (t) => {
    let loads = 0;
    const server = createServer((req, res) => {
      res.setHeader('connection', 'close');
      if (new URL(/** @type {string} */ (req.url), 'http://x').pathname !== '/iframe.html')
        return res.writeHead(404).end();
      loads++;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        `<!doctype html><html><head><meta charset="utf-8"></head><body class="sb-show-main"><div id="storybook-root"></div>${SWITCHING}</body></html>`
      );
    });
    await /** @type {Promise<void>} */ (new Promise((ok) => server.listen(0, '127.0.0.1', ok)));
    const pw = await import('playwright');
    const browser = await pw.chromium.launch();
    t.after(async () => {
      await browser.close();
      server.close();
    });
    const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
    const [leaves, next] = await renderOn(
      browser,
      `http://127.0.0.1:${port}`,
      [
        { id: 'a--leaves', importPath: './a.stories.js' },
        { id: 'a--next', importPath: './a.stories.js' },
      ],
      tempDir('runtime-switch', t)
    );
    assert.equal(loads, 1, 'the second story was a switch, not a page load');
    assert.ok(leaves.png && next.png);
    assert.deepEqual(leaves.runtime?.errors, [
      { source: 'console', message: 'unmount failed in Leaves' },
    ]);
    assert.deepEqual(leaves.runtime?.warnings, []);
    assert.deepEqual(next.runtime?.errors, []);
    assert.deepEqual(next.runtime?.warnings, [
      { source: 'console', message: 'a timer Leaves left' },
    ]);
  }
);

/**
 * A page whose boot (before the preview prepares the story) has a 120 ms task; the story's own
 * render has one when `heavy`. The preview assigns `window.__STORYBOOK_PREVIEW__` with its channel
 * set, then emits `storyPrepared` and renders, as Storybook's does.
 * @param {boolean} heavy
 */
const booting = (heavy) => `<script>
const busy = () => { const t = performance.now(); while (performance.now() - t < 120); };
busy();
const listeners = {};
const pv = {
  currentRender: null,
  channel: {
    on: (e, f) => (listeners[e] ??= []).push(f),
    off: (e, f) => (listeners[e] = (listeners[e] ?? []).filter((g) => g !== f)),
    emit: () => {},
  },
};
window.__STORYBOOK_PREVIEW__ = pv;
setTimeout(() => {
  (listeners.storyPrepared ?? []).forEach((f) => f());
  setTimeout(() => {
    ${heavy ? 'busy();' : ''}
    document.getElementById('storybook-root').innerHTML = '<b>ok</b>';
    pv.currentRender = { id: new URLSearchParams(location.search).get('id'), phase: 'finished' };
  }, 20);
}, 20);
</script>`;

test(
  'long tasks count from the story’s render on: a page’s boot alerts on no story',
  { skip: needs },
  async (t) => {
    const server = createServer((req, res) => {
      res.setHeader('connection', 'close');
      const u = new URL(/** @type {string} */ (req.url), 'http://x');
      if (u.pathname !== '/iframe.html') return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        `<!doctype html><html><head><meta charset="utf-8"></head><body class="sb-show-main"><div id="storybook-root"></div>${booting(u.searchParams.get('id') === 'a--heavy')}</body></html>`
      );
    });
    await /** @type {Promise<void>} */ (new Promise((ok) => server.listen(0, '127.0.0.1', ok)));
    const pw = await import('playwright');
    const browser = await pw.chromium.launch();
    t.after(async () => {
      await browser.close();
      server.close();
    });
    const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
    const [light, heavy] = await renderOn(
      browser,
      `http://127.0.0.1:${port}`,
      [{ id: 'a--light' }, { id: 'a--heavy' }],
      tempDir('runtime-boot', t)
    );
    assert.ok(light.png && heavy.png);
    assert.equal(light.runtime, undefined, 'the boot task is not the story’s');
    assert.equal(heavy.runtime?.longTasks?.count, 1, JSON.stringify(heavy.runtime));
    assert.ok((heavy.runtime?.longTasks?.longestMs ?? 0) >= 100);
  }
);

// The next story's switch fails as Storybook's does when its file does not import or its loader
// throws: an error logged, no `storyChanged`, no `storyRendered`. Loaded fresh, it renders.
const FAILING_SWITCH = `<script>
const root = document.getElementById('storybook-root');
const listeners = {};
const render = (id) => {
  root.innerHTML = '<b>' + id + '</b>';
  pv.currentRender = { id, phase: 'finished' };
  (listeners.storyRendered ?? []).slice().forEach((f) => f(id));
};
const pv = (window.__STORYBOOK_PREVIEW__ = {
  currentRender: null,
  channel: {
    on: (e, f) => (listeners[e] ??= []).push(f),
    off: (e, f) => (listeners[e] = (listeners[e] ?? []).filter((g) => g !== f)),
    emit: (e) => {
      if (e === 'setCurrentStory') setTimeout(() => console.error('the loader of Broken threw'), 20);
    },
  },
});
render(new URLSearchParams(location.search).get('id'));
</script>`;

test(
  'a switch that never renders the next story: its error is that story’s, not the last one’s',
  { skip: needs },
  async (t) => {
    let loads = 0;
    const server = createServer((req, res) => {
      res.setHeader('connection', 'close');
      if (new URL(/** @type {string} */ (req.url), 'http://x').pathname !== '/iframe.html')
        return res.writeHead(404).end();
      loads++;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        `<!doctype html><html><head><meta charset="utf-8"></head><body class="sb-show-main"><div id="storybook-root"></div>${FAILING_SWITCH}</body></html>`
      );
    });
    await /** @type {Promise<void>} */ (new Promise((ok) => server.listen(0, '127.0.0.1', ok)));
    const pw = await import('playwright');
    const browser = await pw.chromium.launch();
    t.after(async () => {
      await browser.close();
      server.close();
    });
    const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
    const [clean, broken] = await renderOn(
      browser,
      `http://127.0.0.1:${port}`,
      [
        { id: 'a--clean', importPath: './a.stories.js' },
        { id: 'a--broken', importPath: './a.stories.js' },
      ],
      tempDir('runtime-failed-switch', t)
    );
    assert.equal(loads, 2, 'the switch failed and the next story was loaded again');
    assert.equal(
      clean.runtime,
      undefined,
      'the clean story is not charged with the switch’s error'
    );
    assert.ok(broken.png);
    assert.deepEqual(
      broken.runtime?.errors,
      [{ source: 'console', message: 'the loader of Broken threw' }],
      'the failed switch’s error is the story’s it was switching to'
    );
  }
);
