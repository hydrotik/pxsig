// test-layer: browser — the resize and remount happen in a real page
/**
 * capture-widths-page.test.mjs — a width suite's story rendered at every width on one page
 * (lib/capture/render.mjs, plan.mjs): resized in place and remounted, its capture at each width is
 * byte for byte the one a fresh browser context at that viewport takes, for a story whose layout
 * changes with the width (media queries), that measures itself once when it mounts, and has an
 * interaction state. The stand-in preview speaks Storybook's channel: `setCurrentStory` and
 * `forceRemount` in, `storyRendered` out.
 *
 *   node --test packages/pxsig/test/capture-widths-page.test.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { renderStories } from '../src/lib/capture.mjs';
import { tempDir } from './fixture.mjs';
import { skipUnless } from './strict.mjs';
import { howDiffer } from './text-helpers.mjs';
/** @import { PlannedEntry } from '../src/lib/capture/plan.mjs' */

const require = createRequire(import.meta.url);
const chromium = await (async () => {
  try {
    await (await require('playwright').chromium.launch()).close();
    return true;
  } catch {
    return null;
  }
})();

// One column, two from 600px, four from 1000px; the note says the width the story measured when
// it mounted (and never again), as a component that measures itself does.
const STYLE = `<style>body{margin:0;background:#fff;color:#111;font:16px/20px sans-serif}
#storybook-root{display:block;padding:8px}
.cards{display:grid;grid-template-columns:1fr;gap:8px}
@media (min-width:600px){.cards{grid-template-columns:repeat(2,1fr)}}
@media (min-width:1000px){.cards{grid-template-columns:repeat(4,1fr)}}
.card{height:40px;background:#36c}.panel{background:#c63;height:30px}
</style>`;
const STORY = `<button class="toggle">Menu</button><div class="panel" hidden></div>
<p class="note"></p><div class="cards"><div class="card"></div><div class="card"></div><div class="card"></div><div class="card"></div></div>`;
const PREVIEW = `<script>
const root = document.getElementById('storybook-root');
const listeners = {};
const mount = (id) => {
  root.innerHTML = ${JSON.stringify(STORY)};
  root.querySelector('.note').textContent = 'Mounted at ' + root.clientWidth + 'px';
  root.querySelector('.toggle').onclick = () => (root.querySelector('.panel').hidden = false);
  pv.currentRender = { id, phase: 'finished' };
  (listeners.storyRendered ?? []).slice().forEach((f) => f(id));
};
const pv = (window.__STORYBOOK_PREVIEW__ = {
  currentRender: null,
  channel: {
    on: (e, f) => (listeners[e] ??= []).push(f),
    off: (e, f) => (listeners[e] = (listeners[e] ?? []).filter((g) => g !== f)),
    emit: (e, p) => {
      if (e === 'setCurrentStory' || e === 'forceRemount') setTimeout(() => mount(p.storyId), 20);
    },
  },
});
mount(new URLSearchParams(location.search).get('id'));
</script>`;

async function standIn() {
  let loads = 0;
  const server = createServer((req, res) => {
    res.setHeader('connection', 'close');
    if (new URL(/** @type {string} */ (req.url), 'http://x').pathname !== '/iframe.html')
      return res.writeHead(404).end();
    loads++;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(
      `<!doctype html><html><head><meta charset="utf-8">${STYLE}</head><body class="sb-show-main"><div id="storybook-root"></div>${PREVIEW}</body></html>`
    );
  });
  await /** @type {Promise<void>} */ (new Promise((ok) => server.listen(0, '127.0.0.1', ok)));
  return {
    url: `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`,
    get loads() {
      return loads;
    },
    close: () => server.close(),
  };
}

const WIDTHS = [1280, 390, 768];

/**
 * The story's width entries as the manifest writes them: configured width order, its state after it.
 * @returns {PlannedEntry[]}
 */
function entries() {
  /** @type {PlannedEntry[]} */
  const out = [];
  for (const state of [null, 'open'])
    for (const width of WIDTHS) {
      const group = `cards--grid${state ? `__${state}` : ''}@light`;
      out.push({
        id: `${group}-${width}`,
        story: 'cards--grid',
        importPath: './cards.stories.jsx',
        colorScheme: 'light',
        viewport: [width, 300],
        width,
        group,
        ...(state ? { interaction: { name: 'open', action: 'click', target: '.toggle' } } : {}),
      });
    }
  return out;
}

test(
  "a story's widths render on one page, each as a fresh context at that viewport captures it",
  { skip: skipUnless(chromium, 'no Chromium') },
  async (t) => {
    const sb = await standIn();
    const browser = await require('playwright').chromium.launch();
    t.after(async () => {
      await browser.close();
      sb.close();
    });
    const opts = { baseUrl: sb.url, settleMs: 0, project: /** @type {never} */ ({ config: {} }) };
    const list = entries();

    const together = tempDir('widths-one-page', t);
    const one = await renderStories(browser, list, together, opts);
    for (const r of one.results) assert.ok(!r.error, String(r.error));
    assert.equal(one.reloads, 1, 'one page load for every width and state');
    assert.equal(sb.loads, 1);

    // The reference: each entry alone, in a context of its own opened at its viewport.
    const apart = tempDir('widths-own-context', t);
    for (const e of list) {
      const r = await renderStories(browser, [e], apart, opts);
      assert.ok(!r.results[0].error, String(r.results[0].error));
    }
    assert.equal(sb.loads, 1 + list.length);

    for (const e of list) {
      const png = `${e.id}.png`;
      const img = PNG.sync.read(readFileSync(join(together, png)));
      assert.equal(img.width, e.width, `${e.id}: the capture is the width wide`);
      assert.equal(howDiffer(join(together, png), join(apart, png)), '', `${e.id}: same capture`);
    }
    // The layout does change with the width: no two widths of the story look the same.
    const shots = WIDTHS.map((w) => readFileSync(join(together, `cards--grid@light-${w}.png`)));
    assert.equal(new Set(shots.map((b) => b.toString('base64'))).size, WIDTHS.length);
  }
);
