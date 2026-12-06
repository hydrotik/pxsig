/**
 * "Review records to repair" in the coverage banner (parts/RecordRepair.tsx): shown while the ledger
 * reports `baseline-pair-mismatch`, it opens Review Stories on "Records to repair": the plan's
 * eligible entries as cards that open the inspector, under a bar that posts nothing until a person
 * confirms. The post names each listed entry with the file sha256 it was listed with, then the
 * repaired entries are queued for a re-check. Without the dashboard link the repair is disabled.
 * Skips when no Chromium.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { data, entry, row } from '../fixtures/scenarios.mjs';
import { open, setupFlows, skip } from './flows-helpers.mjs';

setupFlows();

const ID = 'ui-button--primary';
const OTHER = 'ui-button--secondary';
const SHA = 'a'.repeat(64);
const plan = {
  createdAt: '2026-11-18T00:00:00.000Z',
  checked: 2,
  mismatched: 2,
  eligible: [
    {
      id: ID,
      file: SHA,
      record: 'b'.repeat(64),
      image: 'c'.repeat(64),
      why: 'only pxsig migrate approved it',
    },
  ],
  ineligible: [
    {
      id: OTHER,
      file: SHA,
      record: 'd'.repeat(64),
      image: 'e'.repeat(64),
      reasons: ['no latest render'],
    },
  ],
};

/** The ledger with the setup error. */
function mismatched() {
  const d = data({ rows: [row(ID), row(OTHER)], entries: [entry(ID, []), entry(OTHER, [])] });
  d.integrity.setup = [
    {
      code: 'baseline-pair-mismatch',
      severity: 'error',
      count: 2,
      reason: '2 baselines hold a record and an image from different renders',
    },
  ];
  return d;
}

/** @param {import('playwright').Page} page */
const planRoute = (page) =>
  page.route('**/__pxsig/record-repair-plan**', (route) =>
    route.fulfill({ json: { project: 'demo', plan } })
  );

/** @param {import('playwright').Page} page */
const toRepair = async (page) => {
  await page.getByRole('button', { name: 'Review records to repair' }).click();
  return page.getByRole('region', { name: 'Repair Baseline Records' });
};

test('lists the eligible entries as cards, posts only after the confirm, then re-checks', async (t) => {
  if (skip) return t.skip(skip);
  const { page, posts } = await open(mismatched(), {
    approving: { allowed: true, folder: 'demo', command: 'pxsig serve --link' },
    routes: planRoute,
    answers: {
      'record-repair': { ok: true, batch: 'b1-dashboard', repaired: [ID], notWritten: [] },
      check: { queued: [ID] },
    },
  });
  try {
    const group = await toRepair(page);
    await group
      .getByText('2 records differ from their image · 1 eligible · 1 not eligible')
      .waitFor();
    // The banner's button would open the view already open.
    assert.equal(await page.getByRole('button', { name: 'Review records to repair' }).count(), 0);
    assert.ok(await group.getByText('1 not eligible', { exact: true }).isVisible());
    // The eligible entry is a card, and only it: the card opens the inspector.
    const card = page.getByRole('button', { name: new RegExp(ID) });
    await card.waitFor();
    // The card opens the inspector on that entry; closing it comes back to the view.
    await card.click();
    await page.getByRole('dialog').getByText(ID).first().waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    assert.equal(await page.getByRole('button', { name: new RegExp(OTHER) }).count(), 0);
    assert.equal(
      posts.filter((p) => p.name === 'record-repair').length,
      0,
      'nothing before the confirm'
    );
    await group.getByRole('button', { name: 'Repair 1 record' }).click();
    await page
      .getByText('Repaired 1 · not written 0 · batch b1-dashboard · re-checking 1 entry')
      .waitFor();
    const sent = posts.filter((p) => p.name === 'record-repair');
    assert.deepEqual(
      sent.map((p) => p.body.items),
      [[{ id: ID, file: SHA }]]
    );
    // The repaired entries only, after the repair.
    assert.deepEqual(
      posts.filter((p) => p.name === 'check').map((p) => p.body.ids),
      [[ID]]
    );
    assert.ok(
      posts.findIndex((p) => p.name === 'check') >
        posts.findIndex((p) => p.name === 'record-repair')
    );
  } finally {
    await page.close();
  }
});

test('a hidden card is not repaired; cancel posts nothing; without the link the repair is disabled', async (t) => {
  if (skip) return t.skip(skip);
  const a = await open(mismatched(), {
    approving: { allowed: true, folder: 'demo', command: 'pxsig serve --link' },
    routes: planRoute,
  });
  try {
    const group = await toRepair(a.page);
    await group.getByRole('button', { name: 'Repair 1 record' }).waitFor();
    // A search that hides the eligible card leaves nothing to repair, and says so.
    await a.page.getByPlaceholder('Filter by story ID').fill('secondary');
    await group.getByText('1 eligible entry not on screen', { exact: false }).waitFor();
    assert.equal(await group.getByRole('button', { name: 'Repair 1 record' }).count(), 0);
    await a.page.getByPlaceholder('Filter by story ID').fill('');
    await group.getByRole('button', { name: 'Repair 1 record' }).waitFor();
    await group.getByRole('button', { name: 'Cancel' }).click();
    await group.waitFor({ state: 'detached' });
    assert.equal(a.posts.filter((p) => p.name === 'record-repair').length, 0);
  } finally {
    await a.page.close();
  }
  const b = await open(mismatched(), {
    approving: { allowed: false, folder: 'demo', command: 'pxsig serve --link' },
    routes: planRoute,
  });
  try {
    const button = (await toRepair(b.page)).getByRole('button', { name: 'Repair 1 record' });
    await button.waitFor();
    assert.equal(await button.isDisabled(), true);
  } finally {
    await b.page.close();
  }
});
