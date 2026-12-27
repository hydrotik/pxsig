/**
 * The inspector's stage in a real browser, against a mocked server (see flows-helpers.mjs): moving
 * to an entry whose images have another size lands fitted for the new size, as pressing Fit would.
 * Skips when no Chromium is available.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleImages } from '../../pxsig/src/dashboard-check/server.mjs';
import { data, entry, row } from '../fixtures/scenarios.mjs';
import { setupFlows, skip, open } from './flows-helpers.mjs';

setupFlows();

const wide = 'ui-card--wide';
const small = 'ui-card--small';
const d = data({ rows: [row(wide), row(small)], entries: [entry(wide), entry(small)] });
const SIZES = { [wide]: sampleImages(960, 300), [small]: sampleImages(240, 160) };

/** @param {import('playwright').Page} page */
const settled = (page) =>
  page.waitForFunction(
    () => document.querySelector('[data-mode]') && !document.querySelector('[aria-busy="true"]')
  );
/** Where the stage draws the image: the viewer's pan and zoom. @param {import('playwright').Page} page */
const view = (page) =>
  page.evaluate(() => {
    const el = /** @type {HTMLElement} */ (document.querySelector('[data-mode]'));
    const v = (/** @type {string} */ k) => el.style.getPropertyValue(k);
    return { tx: v('--dv-tx'), ty: v('--dv-ty'), zoom: v('--dv-zoom') };
  });

test('the next entry opens fitted for its own image size', async (t) => {
  if (skip) return t.skip(skip);
  // Each entry's images at its own size, slow, so the next entry's arrive well after the move.
  const images = async (/** @type {string} */ u) => {
    const id = Object.keys(SIZES).find((k) => u.includes(`/${k}.`));
    await new Promise((ok) => setTimeout(ok, 300));
    return id ? SIZES[id] : null;
  };
  const { page, errors } = await open(d, { hash: `#inspect=${wide}`, images });
  try {
    await page.getByRole('heading', { name: wide, exact: true }).waitFor();
    await settled(page);
    for (const id of [small, wide]) {
      await page.keyboard.press('ArrowRight');
      await page.getByRole('heading', { name: id, exact: true }).waitFor();
      await settled(page);
      const landed = await view(page);
      await page.getByRole('button', { name: 'Fit', exact: true }).click();
      assert.deepEqual(landed, await view(page), `${id}: as Fit places it`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test('the key help stays where it is when the images arrive', async (t) => {
  if (skip) return t.skip(skip);
  // Slow images: the stage shows its loading note first, as on a slow first load.
  const images = async (/** @type {string} */ u) => {
    await new Promise((ok) => setTimeout(ok, 300));
    return u.includes(`/${small}.`) ? SIZES[small] : null;
  };
  const { page, errors } = await open(d, { hash: `#inspect=${small}`, images });
  try {
    // The stage's column, busy until the images are drawn; the key help is its last row.
    const wrap = await page.waitForSelector('[aria-busy="true"]');
    await page.locator('[aria-busy="true"]').getByText('Loading').waitFor();
    // From the key help's foot to the column's: 0 once the stage fills the column. Measured within
    // the column, so the dialog's opening motion does not count.
    const gap = () =>
      wrap.evaluate((w) => {
        const help = /** @type {Element} */ (w.lastElementChild);
        return Math.round(w.getBoundingClientRect().bottom - help.getBoundingClientRect().bottom);
      });
    const loading = await gap();
    await settled(page);
    assert.equal(await gap(), 0);
    assert.equal(loading, 0, 'the key help sits at the foot while the images load');
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});
