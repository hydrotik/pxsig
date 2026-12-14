/**
 * react-probe-browser.test.mjs — the React probe on React 19's own builds in a real Chromium: real
 * fibers (unmounts through `deletions`, why a component rendered, spans with React's times), its
 * counts equal to render counting's; and through renderStories, as `pxsig check` renders, the
 * record beside the PNG and the row's `perf`, with the same image as without the probe.
 *
 *   node --test packages/pxsig/test/react-probe-browser.test.mjs
 */
// test-layer: browser — React's fibers, commits and timings exist only in a page running React
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { READ_RENDERS, reactHook, rowRenders } from '../src/lib/capture/react-hook.mjs';
import {
  PROBE_MARK,
  READ_PROBE,
  perfFile,
  perfRecord,
  reactProbe,
  rowPerf,
} from '../src/lib/capture/react-probe.mjs';
import { tempDir } from './fixture.mjs';
import { reactBundle } from './react-page.mjs';
import { skipUnless } from './strict.mjs';
import { renderOn, standIn } from './text-helpers.mjs';
/** @import { Browser, Page } from 'playwright' */
/** @import { RenderRead } from '../src/types/react.js' */
/** @import { ProbeRead } from '../src/types/perf.js' */
/** @import { RenderEntry } from '../src/types/t4.js' */

const require = createRequire(import.meta.url);

// Stories: a list whose button relabels the first item, drops the last and switches a theme
// context; and a 1,000-row grid of 5,000 components for the cost.
const STORIES = `(() => {
  const React = window.__require('react');
  const { createRoot } = window.__require('react-dom/client');
  const h = React.createElement;
  const Theme = React.createContext('light');
  const Item = ({ label }) => h('li', null, label);
  const Leaf = ({ n }) => h('i', null, n);
  const Gone = () => h('li', null, h(Leaf, { n: 9 }));
  const Reader = () => h('b', null, React.useContext(Theme));
  const Toggle = () => {
    const [on, setOn] = React.useState(false);
    return h(Theme.Provider, { value: on ? 'dark' : 'light' },
      h('button', { id: 'go', onClick: () => setOn(true) }, 'go'),
      h('ul', null, h(Item, { label: on ? 'first' : 'one' }), h(Item, { label: 'two' }), on ? null : h(Gone)),
      h(Reader));
  };
  const Grid = () => h('div', null, Array.from({ length: 1000 }, (_, r) =>
    h('div', { key: r }, Array.from({ length: 5 }, (_, k) => h(Leaf, { key: k, n: r * 5 + k })))));
  const stories = { Toggle, Grid };
  window.mount = (name, el) => createRoot(el ?? document.getElementById('root')).render(h(stories[name]));
})();`;

/** @type {Browser | null} */
const browser = await (async () => {
  if (!reactBundle) return null;
  try {
    return await require('playwright').chromium.launch();
  } catch {
    return null;
  }
})();
const skip = skipUnless(browser, "React's builds or Playwright's Chromium are not available");
after(() => browser?.close());

/**
 * A page with the hook and the probe (defined before React loads, as the init scripts do), React
 * in one of its builds and the stories.
 * @param {'development' | 'production'} build
 * @param {{ probe?: boolean }} [opts]
 */
async function open(build, { probe = true } = {}) {
  const page = await /** @type {Browser} */ (browser).newPage();
  await page.setContent('<div id="root"></div>');
  await page.evaluate(reactHook);
  if (probe) await page.evaluate(reactProbe);
  await page.addScriptTag({
    content: /** @type {NonNullable<typeof reactBundle>} */ (reactBundle)(build),
  });
  await page.addScriptTag({ content: STORIES });
  return page;
}

/**
 * @param {Page} page
 * @param {string} name
 */
async function mount(page, name) {
  // STORIES defines `mount` on the page.
  await page.evaluate(
    (n) => /** @type {{ mount: (n: string) => void }} */ (/** @type {unknown} */ (window)).mount(n),
    name
  );
  await page.waitForTimeout(300);
}

test(
  'real React: unmounts, why it rendered, spans; the same counts as render counting',
  { skip },
  async (t) => {
    for (const build of /** @type {const} */ (['development', 'production'])) {
      await t.test(build, async () => {
        const page = await open(build);
        try {
          await mount(page, 'Toggle');
          const first = /** @type {RenderRead} */ (await page.evaluate(READ_RENDERS));
          await page.evaluate(PROBE_MARK, 'interaction');
          await page.click('#go');
          await page.waitForTimeout(300);
          const second = /** @type {RenderRead} */ (await page.evaluate(READ_RENDERS));
          await page.evaluate(PROBE_MARK, 'capture');
          const read = /** @type {ProbeRead} */ (await page.evaluate(READ_PROBE));
          assert.equal(read.broken, false);
          const rec = perfRecord(read, { settled: true });
          /** @param {string} name */
          const comp = (name) => rec.components.find((c) => c.name === name);
          // Gone and the Leaf under it leave through the list's `deletions`.
          assert.deepEqual([comp('Gone')?.unmounts, comp('Leaf')?.unmounts], [1, 1]);
          // The first item's label changed; the second rendered with equal props.
          assert.deepEqual(comp('Item')?.why, {
            props: 1,
            state: 0,
            context: 0,
            hooks: 0,
            parent: 1,
          });
          assert.deepEqual(comp('Item')?.whyKeys, ['label']);
          assert.equal(comp('Toggle')?.why.state, 1);
          assert.equal(comp('Reader')?.why.context, 1);
          assert.doesNotMatch(JSON.stringify(rec), /first|dark/);
          const timed = rec.spans.filter((s) => s.self !== null);
          if (build === 'development') {
            assert.equal(timed.length, rec.spans.length);
            assert.ok(rec.commits.every((c) => typeof c.dur === 'number'));
          } else {
            assert.equal(timed.length, 0);
            assert.ok(rec.commits.every((c) => c.dur === null));
          }
          // The probe's counts are render counting's, on the same commits.
          const row = /** @type {NonNullable<ReturnType<typeof rowPerf>>} */ (rowPerf(rec, true));
          const v1 = /** @type {NonNullable<ReturnType<typeof rowRenders>>} */ (
            rowRenders(first, second)
          );
          assert.deepEqual(
            {
              commits: row.counts?.mount.commits,
              rendered: row.counts?.mount.rendered,
              mounted: row.counts?.mount.mounted,
            },
            v1.mount
          );
          assert.deepEqual(row.counts?.interaction, v1.interaction);
          assert.equal(row.counts?.unmounted, 2);
        } finally {
          await page.close();
        }
      });
    }
  }
);

test(
  'cost: the probe adds a small share of React’s own time on 5,000 components',
  { skip },
  async (t) => {
    // As the hook's budget test (react-renders.test.mjs): React's time and the hook's, in the same
    // page and task, the least of seven fresh pages; here the hook's walk with the probe beside it.
    /** @type {{ hook: number, react: number }[]} */
    const runs = [];
    for (let i = 0; i < 7; i++) {
      const page = await open('development');
      try {
        await page.evaluate(() => {
          const w = /** @type {{ mount: (n: string) => void, __spent?: unknown }} */ (
            /** @type {unknown} */ (window)
          );
          const hook = /** @type {NonNullable<Window['__REACT_DEVTOOLS_GLOBAL_HOOK__']>} */ (
            window.__REACT_DEVTOOLS_GLOBAL_HOOK__
          );
          const on = /** @type {NonNullable<typeof hook.onCommitFiberRoot>} */ (
            hook.onCommitFiberRoot
          );
          const spent = { hook: 0, react: 0, mark: 0 };
          w.__spent = spent;
          const mountIt = w.mount;
          w.mount = (n) => {
            spent.mark = performance.now();
            mountIt(n);
          };
          hook.onCommitFiberRoot = (...a) => {
            const t0 = performance.now();
            spent.react += t0 - spent.mark;
            on(...a);
            spent.mark = performance.now();
            spent.hook += spent.mark - t0;
          };
        });
        await mount(page, 'Grid');
        const read = /** @type {ProbeRead} */ (await page.evaluate(READ_PROBE));
        assert.equal(read.totals.mount?.rendered, 5001);
        runs.push(
          await page.evaluate(
            () =>
              /** @type {{ __spent: { hook: number, react: number } }} */ (
                /** @type {unknown} */ (window)
              ).__spent
          )
        );
      } finally {
        await page.close();
      }
    }
    const shares = runs.map((x) => x.hook / x.react);
    const share = Math.min(...shares);
    t.diagnostic(
      `hook + probe / React ms (development): ${runs.map((x) => `${x.hook.toFixed(1)}/${x.react.toFixed(1)}`).join(', ')}; least share ${(share * 100).toFixed(1)}%`
    );
    assert.ok(
      share <= 0.25,
      `hook and probe took at least ${(share * 100).toFixed(1)}% of React's time`
    );
  }
);

test(
  'renderStories: the record beside the PNG and the row’s perf, the same image as without it',
  { skip },
  async (t) => {
    // Inline in the page's head: a `</script` inside React's source would end the tag.
    const bundle = /** @type {NonNullable<typeof reactBundle>} */ (reactBundle)(
      'development'
    ).replace(/<\/script/gi, '<\\/script');
    const story = (/** @type {string} */ name) =>
      `<div id="app"></div><script>window.mount(${JSON.stringify(name)}, document.getElementById('app'))</script>`;
    const sb = await standIn(
      { 'list--toggle': story('Toggle'), 'list--static': story('Toggle') },
      `<script>${bundle}</script><script>${STORIES}</script>`
    );
    t.after(() => sb.close());
    const b = /** @type {Browser} */ (browser);
    /** @type {RenderEntry[]} */
    const entries = [
      { id: 'list--static' },
      { id: 'list--toggle', interaction: { name: 'click', action: 'click', target: '#go' } },
    ];
    const off = tempDir('probe-off', t);
    const on = tempDir('probe-on', t);
    // Off: no hook on the page at all. On: the default, no key set.
    const without = await renderOn(b, sb.url, entries, off, { perf: { probe: false } });
    const withProbe = await renderOn(b, sb.url, entries, on, {});
    for (const [i, e] of entries.entries()) {
      assert.ok(!withProbe[i].error, String(withProbe[i].error));
      // The probe never changes the image.
      assert.ok(
        readFileSync(join(on, `${e.id}.png`)).equals(readFileSync(join(off, `${e.id}.png`))),
        `${e.id}: the PNGs differ`
      );
      assert.equal(existsSync(perfFile(join(off, `${e.id}.png`))), false);
      assert.equal('perf' in without[i], false);
      assert.equal('renders' in without[i], false);
      const rec = JSON.parse(readFileSync(perfFile(join(on, `${e.id}.png`)), 'utf8'));
      assert.equal(rec.v, 1);
      assert.equal(rec.build, 'development');
      assert.equal(typeof rec.window.capture, 'number');
      assert.equal(rec.env.samples, 0);
      assert.ok(withProbe[i].renders, 'renders v1 is still written');
    }
    const [plain, clicked] = withProbe;
    assert.equal(plain.perf?.counts?.interaction, undefined);
    assert.deepEqual(clicked.perf?.counts?.interaction, {
      commits: clicked.renders?.interaction?.commits,
      rendered: clicked.renders?.interaction?.rendered,
    });
    assert.equal(clicked.perf?.counts?.unmounted, 2);
    assert.equal(
      clicked.perf?.counts?.mount.rendered,
      /** @type {NonNullable<typeof clicked.renders>} */ (clicked.renders).mount.rendered
    );
  }
);
