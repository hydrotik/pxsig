// test-layer: browser — the inspector's decision group, its link gate and its posts exist only in a page.
/**
 * "Mark reviewed" in the inspector (inspector/controls.tsx `ReviewButtons`, useInspectorActions
 * `mark`): on a passing entry whose baseline no person approved (the ledger's `unreviewed`), it
 * sits in Approve's place and posts nothing until a person clicks it; the click posts the entry and
 * the sha256 the ledger assessed. Once marked, it reads "Reviewed" and Undo takes it back. Without
 * the dashboard link it is disabled. Every /__pxsig/ request is answered by page.route; nothing can
 * write. Each action waits for its post's response, not its request: page.route's handler logs the
 * post before it answers, and a request can be seen before the handler has run. Skips when no
 * Chromium is available.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changed, data, entry, row } from '../fixtures/scenarios.mjs';
import { open, setupFlows, skip } from './flows-helpers.mjs';

setupFlows();

const ID = 'ui-button--primary';
const SHA = 'a'.repeat(64);
const linked = { allowed: true, folder: 'demo', command: 'pxsig serve --link' };

/** A passing entry whose baseline a migration wrote: in the review queue. */
const unreviewed = () =>
  data({
    rows: [row(ID)],
    entries: [{ ...entry(ID), unreviewed: { queue: 1, by: 'migrate', sha256: SHA } }],
  });

/** @param {import('playwright').Page} page @param {string} name */
const button = (page, name) => page.getByRole('dialog').getByRole('button', { name, exact: true });

test('Mark reviewed sits in Approve’s place and posts the entry and its bytes on a click only', async (t) => {
  if (skip) return t.skip(skip);
  const { page, posts, errors } = await open(unreviewed(), {
    hash: `#inspect=${ID}`,
    images: true,
    approving: linked,
    answers: { 'mark-reviewed': { ok: true, project: 'demo', id: ID, entry: null } },
  });
  try {
    const mark = button(page, 'Mark reviewed');
    await mark.waitFor();
    assert.equal(await button(page, 'Approve').count(), 0, 'no Approve beside it');
    await page.getByRole('dialog').getByText('Unreviewed: written by pxsig migrate').waitFor();
    assert.equal(posts.length, 0, 'nothing posted before the click');
    // The click waits for the button to be enabled (the images drawn).
    await Promise.all([page.waitForResponse('**/__pxsig/mark-reviewed'), mark.click()]);
    assert.deepEqual(
      posts.filter((p) => p.name === 'mark-reviewed').map((p) => p.body),
      [{ project: 'demo', id: ID, sha256: SHA }]
    );
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test('once marked it reads Reviewed, and Undo takes the review back', async (t) => {
  if (skip) return t.skip(skip);
  const d = {
    ...data({ rows: [row(ID)], entries: [entry(ID)] }),
    review: { [ID]: { state: 'reviewed', at: '2026-12-06T00:00:00.000Z' } },
  };
  const { page, posts } = await open(d, {
    hash: `#inspect=${ID}`,
    images: true,
    approving: linked,
  });
  try {
    await page.getByRole('dialog').getByText('Reviewed', { exact: true }).waitFor();
    assert.equal(
      await button(page, 'Reject').isDisabled(),
      true,
      'nothing to reject on a reviewed pass'
    );
    assert.equal(await button(page, 'Mark reviewed').isDisabled(), true);
    await Promise.all([page.waitForResponse('**/__pxsig/unreview'), button(page, 'Undo').click()]);
    assert.deepEqual(
      posts.filter((p) => p.name === 'unreview').map((p) => p.body),
      [{ project: 'demo', id: ID }]
    );
    assert.equal(posts.filter((p) => p.name === 'mark-reviewed').length, 0);
  } finally {
    await page.close();
  }
});

test('without the dashboard link Mark reviewed is disabled', async (t) => {
  if (skip) return t.skip(skip);
  const { page, posts } = await open(unreviewed(), {
    hash: `#inspect=${ID}`,
    images: true,
    approving: { allowed: false, folder: 'demo', command: 'pxsig serve --link' },
  });
  try {
    const mark = button(page, 'Mark reviewed');
    await mark.waitFor();
    assert.equal(await mark.isDisabled(), true);
    assert.equal(posts.length, 0);
  } finally {
    await page.close();
  }
});

test('without the dashboard link A and R decide nothing, as their buttons are disabled', async (t) => {
  if (skip) return t.skip(skip);
  const { page, posts } = await open(data({ rows: [row(ID, changed)], entries: [entry(ID)] }), {
    hash: `#inspect=${ID}`,
    images: true,
    approving: { allowed: false, folder: 'demo', command: 'pxsig serve --link' },
  });
  try {
    const approve = button(page, 'Approve');
    await approve.waitFor();
    assert.equal(await approve.isDisabled(), true);
    await page.waitForTimeout(600);
    await page.keyboard.press('a');
    await page.keyboard.press('r');
    await page.waitForTimeout(400);
    assert.deepEqual(
      posts.map((p) => p.name),
      [],
      'no decision from a key without the link'
    );
  } finally {
    await page.close();
  }
});

test('A and R do what their buttons allow: nothing on a passing, unchanged entry', async (t) => {
  if (skip) return t.skip(skip);
  // A on such an entry, its Approve disabled, would otherwise write its render as the baseline.
  for (const d of [data({ rows: [row(ID)], entries: [entry(ID)] }), unreviewed()]) {
    const { page, posts } = await open(d, {
      hash: `#inspect=${ID}`,
      images: true,
      approving: linked,
    });
    try {
      const reject = button(page, 'Reject');
      await reject.waitFor();
      assert.equal(await reject.isDisabled(), true);
      // The images drawn: the keys would act from here on.
      await page.waitForTimeout(600);
      await page.keyboard.press('a');
      await page.keyboard.press('r');
      await page.waitForTimeout(400);
      assert.deepEqual(
        posts.map((p) => p.name),
        [],
        'no approve, reject or mark-reviewed from a key'
      );
    } finally {
      await page.close();
    }
  }
});

test('after a reject here, the entry fixed and unreviewed, Mark reviewed still posts', async (t) => {
  if (skip) return t.skip(skip);
  // A decision made here (a reject) must not leave the next click doing nothing until a reload.
  const d = data({ rows: [row(ID, changed)], entries: [entry(ID)] });
  let fixed = false;
  const { page, posts } = await open(d, {
    hash: `#inspect=${ID}`,
    images: true,
    approving: linked,
    answers: { 'mark-reviewed': { ok: true, project: 'demo', id: ID, entry: null } },
    // The stream reconnects every 200 ms; once fixed, each connection says the data changed.
    routes: (p) =>
      p.route('**/__pxsig/events', (route) =>
        route.fulfill({
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
          body: `retry: 200\nevent: hello\ndata: {}\n\n${fixed ? 'event: data\ndata: {}\n\n' : ''}`,
        })
      ),
  });
  try {
    const reject = button(page, 'Reject');
    await reject.waitFor();
    // The images drawn: Reject opens its reason row, and Enter rejects.
    await page.waitForTimeout(600);
    await reject.click();
    await page.getByRole('textbox', { name: 'Reason' }).waitFor();
    await Promise.all([page.waitForResponse('**/__pxsig/reject'), page.keyboard.press('Enter')]);
    // The author fixed it: a check passed (the rejection dropped), its bytes unreviewed.
    Object.assign(d, unreviewed(), { review: {} });
    fixed = true;
    const mark = button(page, 'Mark reviewed');
    await mark.waitFor();
    await Promise.all([page.waitForResponse('**/__pxsig/mark-reviewed'), mark.click()]);
    assert.deepEqual(
      posts.filter((p) => p.name === 'mark-reviewed').map((p) => p.body),
      [{ project: 'demo', id: ID, sha256: SHA }]
    );
  } finally {
    await page.close();
  }
});

test('a pass only on a retry offers no Mark reviewed', async (t) => {
  if (skip) return t.skip(skip);
  const d = unreviewed();
  d.check.rows[0] = { ...d.check.rows[0], flaky: true, retry: { attempt: 1 } };
  const { page, posts } = await open(d, {
    hash: `#inspect=${ID}`,
    images: true,
    approving: linked,
  });
  try {
    await button(page, 'Approve').waitFor();
    assert.equal(await button(page, 'Mark reviewed').count(), 0);
    assert.equal(posts.length, 0);
  } finally {
    await page.close();
  }
});

test('marked here, then its baseline rewritten and unreviewed: Mark reviewed posts the new bytes', async (t) => {
  if (skip) return t.skip(skip);
  // The earlier Mark reviewed must not make a second click do nothing until the inspector remounts.
  const d = unreviewed();
  let rewritten = false;
  const NEW = 'b'.repeat(64);
  const { page, posts } = await open(d, {
    hash: `#inspect=${ID}`,
    images: true,
    approving: linked,
    answers: { 'mark-reviewed': { ok: true, project: 'demo', id: ID, entry: null } },
    // The stream reconnects every 200 ms; once rewritten, each connection says the data changed.
    routes: (p) =>
      p.route('**/__pxsig/events', (route) =>
        route.fulfill({
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
          body: `retry: 200\nevent: hello\ndata: {}\n\n${rewritten ? 'event: data\ndata: {}\n\n' : ''}`,
        })
      ),
  });
  try {
    const mark = button(page, 'Mark reviewed');
    await mark.waitFor();
    await Promise.all([page.waitForResponse('**/__pxsig/mark-reviewed'), mark.click()]);
    // A git pull wrote other bytes; a check compared them and dropped the review: unreviewed again.
    const fresh = unreviewed();
    fresh.integrity.entries[0].unreviewed.sha256 = NEW;
    Object.assign(d, fresh, { review: {} });
    rewritten = true;
    await page.waitForTimeout(800);
    await Promise.all([page.waitForResponse('**/__pxsig/mark-reviewed'), mark.click()]);
    assert.deepEqual(
      posts.filter((p) => p.name === 'mark-reviewed').map((p) => p.body.sha256),
      [SHA, NEW]
    );
  } finally {
    await page.close();
  }
});
