/**
 * React renders per step, in a real browser against a mocked server (see flows-helpers.mjs and
 * renders-harness.mjs): the page's mount, the Review section, opening the inspector, the next
 * entry (J), fit (F) and closing. Each step's count of components rendered has a ceiling, so the
 * counts can only go down; lower a ceiling when a change brings its step under it.
 * Each step's counts are printed; PXSIG_RENDERS_REPORT=1 adds the top renderers. The ceilings hold
 * for the default (plain) adapter only: another adapter (PXSIG_FLOWS_ADAPTER) is measured, not held.
 *
 * The page is 1920 CSS px wide, so every section link fits in the top bar with any machine's
 * fonts. At 1280 px a wider fallback font (Linux's, where the plain adapter's system font is
 * another) moves links into the More menu, and the mount renders 37 more components: the bar's
 * fit re-renders the list and the menu's links mount. From 1600 px the counts are the
 * same with every font tried (the system font, Verdana, Courier New, Times New Roman).
 * Skips when no Chromium is available.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setupFlows, skip, open } from './flows-helpers.mjs';
import { EVENTS, HOOK, measure, measureMount } from './renders-harness.mjs';
import { demo } from './renders-demo.mjs';
import { inComponent } from '../fixtures/scenarios.mjs';

setupFlows();

/** Wide enough for every section link with any font (above). */
const WIDTH = 1920;

/**
 * Components rendered per step, at most (plain adapter). Measured: mount 84 (main.tsx's error
 * boundary is one), review 572, open 216 to 221, next 186, fit 2, close 1, with the React
 * Compiler, as the build ships (before it: review 593, open and next 274, fit 6, close 2). Review
 * and the inspector render through their lazy part,
 * src/lazy.ts. Opening and the next entry wait on image loads, and a slower machine can split
 * their commits differently, so those two hold one inspector render (about 50) of room.
 */
const CEILINGS = {
  mount: 84,
  review: 572,
  open: 262,
  next: 232,
  fit: 2,
  close: 1,
};

const approving = { allowed: true, folder: 'demo', command: 'pxsig serve --link' };

test('renders per step stay under their ceilings', async (t) => {
  if (skip) return t.skip(skip);
  const { page, errors } = await open(demo(), {
    approving,
    events: EVENTS,
    images: true,
    init: HOOK,
    width: WIDTH,
  });
  try {
    const steps = {};
    steps.mount = await measureMount(page);
    steps.review = await measure(page, () =>
      page.evaluate(() => {
        location.hash = 'stories';
      })
    );
    steps.open = await measure(page, async () => {
      await page.locator('button[data-status="changed"]').first().click();
      await page.getByRole('dialog').waitFor();
    });
    steps.next = await measure(page, () => page.keyboard.press('j'));
    steps.fit = await measure(page, () => page.keyboard.press('f'));
    steps.close = await measure(page, async () => {
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached' });
    });
    // Every step's counts, before any assertion: a failure on one machine shows them all.
    for (const [name, s] of Object.entries(steps))
      t.diagnostic(
        `${name}: ${s.commits} commits, ${s.rendered} rendered, ${s.mounted} mounted` +
          (process.env.PXSIG_RENDERS_REPORT === '1'
            ? `; ${s.top.map(([n, c]) => `${n} ${c}`).join(', ')}`
            : '')
      );
    assert.deepEqual(errors, []);
    if (process.env.PXSIG_FLOWS_ADAPTER) return;
    const over = Object.entries(steps)
      .filter(([name, s]) => s.rendered > CEILINGS[name])
      .map(
        ([name, s]) =>
          `${name}: ${s.rendered} components rendered, above the ceiling of ${CEILINGS[name]}`
      );
    assert.deepEqual(over, []);
  } finally {
    await page.close();
  }
});

/** An EventSource the test drives (`window.__es`), so the page is live and takes events. */
function fakeEvents() {
  class Fake extends EventTarget {
    constructor() {
      super();
      window.__es = this;
      setTimeout(() => this.dispatchEvent(new MessageEvent('hello', { data: '{}' })));
    }
    close() {}
  }
  window.EventSource = Fake;
}

/**
 * Live events on Review: StoryCard renders per step, at most. A check run that starts renders the
 * card of the entry it checks, its progress no card, and a decision the one card it decides (not
 * the placeholder card of an entry not rendered yet either). Measured: 1, 0 and 1, with 49 cards
 * listed.
 */
const LIVE_CARDS = { running: 1, progress: 0, decision: 1 };

test('live events re-render only the cards they change', async (t) => {
  if (skip) return t.skip(skip);
  const d = demo();
  // A NEW entry not rendered yet: its card is a placeholder row the page makes from the ledger.
  d.integrity.entries.push(
    inComponent('Button', 'ui-button--unrendered', [
      { code: 'unbaselined', severity: 'warn', reason: 'no signature' },
    ])
  );
  const { page, errors } = await open(d, {
    approving,
    hash: '#tab=stories',
    images: true,
    init: `(${String(HOOK)})();(${String(fakeEvents)})();`,
    width: WIDTH,
  });
  const send = (/** @type {string} */ name, /** @type {object} */ body) =>
    page.evaluate(
      ([n, b]) => window.__es.dispatchEvent(new MessageEvent(n, { data: JSON.stringify(b) })),
      [name, body]
    );
  const id = d.check.rows.find((r) => r.metrics && !r.pass)?.id ?? d.check.rows[1].id;
  try {
    await page.locator('button[data-status="changed"]').first().waitFor();
    const steps = {};
    steps.running = await measure(page, () =>
      send('check', { project: 'demo', state: 'running', ids: [id] })
    );
    steps.progress = await measure(page, async () => {
      for (let done = 0; done < 4; done++)
        await send('check', { project: 'demo', state: 'progress', done, total: 1 });
    });
    steps.decision = await measure(page, () =>
      send('review', { project: 'demo', id, entry: { state: 'rejected', at: 'x' } })
    );
    const cards = (/** @type {{ by: Record<string, number> }} */ s) => s.by.StoryCard ?? 0;
    for (const [name, s] of Object.entries(steps))
      t.diagnostic(
        `${name}: ${s.commits} commits, ${s.rendered} rendered, ${cards(s)} StoryCard` +
          (process.env.PXSIG_RENDERS_REPORT === '1'
            ? `; ${s.top.map(([n, c]) => `${n} ${c}`).join(', ')}`
            : '')
      );
    assert.deepEqual(errors, []);
    assert.ok(steps.decision.commits > 0, 'the decision reached the page');
    const over = Object.entries(steps)
      .filter(([name, s]) => cards(s) > LIVE_CARDS[name])
      .map(([name, s]) => `${name}: ${cards(s)} StoryCard renders, above ${LIVE_CARDS[name]}`);
    assert.deepEqual(over, []);
  } finally {
    await page.close();
  }
});

test('a decision keeps the cards Show more listed', async (t) => {
  if (skip) return t.skip(skip);
  const d = demo(200);
  const { page, errors } = await open(d, {
    approving,
    hash: '#tab=stories',
    init: fakeEvents,
    width: WIDTH,
  });
  try {
    const cards = page.locator('button[data-status]');
    await cards.first().waitFor();
    const first = await cards.count();
    await page.getByRole('button', { name: /^Show more/ }).click();
    await page.waitForFunction(
      (n) => document.querySelectorAll('button[data-status]').length > n,
      first
    );
    const more = await cards.count();
    const id = d.check.rows.find((r) => r.metrics && !r.pass)?.id;
    await page.evaluate(
      (i) =>
        window.__es.dispatchEvent(
          new MessageEvent('review', {
            data: JSON.stringify({ project: 'demo', id: i, entry: { state: 'rejected', at: 'x' } }),
          })
        ),
      id
    );
    await page.locator('button[data-status="rejected"]').first().waitFor();
    assert.equal(await cards.count(), more, `still ${more} cards, not ${first}`);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});
