/**
 * The Reject paths in a real browser, against a mocked server (flows-helpers.mjs): with
 * `rejections.note.ask: false`, the header's Reject posts `reject` and the side panel's
 * Accessibility section's Reject posts `a11y-reject`, at once, with no reason, each with the
 * project and the entry id (flows-reject-note.test.mjs has the reason's row).
 * (flows-decisions.test.mjs pins the buttons' boxes.)
 * Skips when no Chromium is available (PXSIG_CHROMIUM names an executable).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changed, changedIssue, contrast, data, entry, row } from '../fixtures/scenarios.mjs';
import { setupFlows, skip, open, ready, posted } from './flows-helpers.mjs';

setupFlows();

const story = 'ui-button--primary';
const issue = [changedIssue];
const approving = { allowed: true, folder: 'demo', command: 'pnpm exec pxsig serve --link' };
/** One-key reject, with no reason asked (`rejections.note.ask: false`). */
const oneKey = { rejections: { note: { ask: false } } };

test("the header's Reject posts reject with the project and the id", async (t) => {
  if (skip) return t.skip(skip);
  const d = {
    ...data({ rows: [row(story, changed)], entries: [entry(story, issue)] }),
    settings: oneKey,
  };
  const { page, posts } = await open(d, { hash: `#inspect=${story}`, images: true, approving });
  try {
    await ready(page);
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Reject', exact: true })
      .first()
      .click();
    const p = await posted(posts, 'reject');
    assert.ok(p, 'a reject was posted');
    assert.equal(p.body.project, 'demo');
    assert.equal(p.body.id, story);
    assert.deepEqual(Object.keys(p.body).sort(), ['id', 'project'], 'no reason in the body');
  } finally {
    await page.close();
  }
});

test("the Accessibility section's Reject posts a11y-reject", async (t) => {
  if (skip) return t.skip(skip);
  const d = {
    ...data({
      rows: [row(story, { ...changed, a11y: { violations: [contrast], new: 1, baseline: [] } })],
      entries: [entry(story, issue)],
    }),
    settings: oneKey,
  };
  const { page, posts } = await open(d, { hash: `#inspect=${story}`, images: true, approving });
  try {
    await ready(page);
    const a11y = page.locator('aside section', { hasText: 'Accessibility (1)' });
    await a11y.getByRole('button', { name: 'Reject', exact: true }).click();
    const p = await posted(posts, 'a11y-reject');
    assert.ok(p, 'an a11y-reject was posted');
    assert.equal(p.body.project, 'demo');
    assert.equal(p.body.id, story);
    assert.ok(!posts.some((x) => x.name === 'reject'), 'not the visual reject');
  } finally {
    await page.close();
  }
});
