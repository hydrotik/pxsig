/**
 * capture-widths.test.mjs — how renderStories hands out a width suite's entries
 * (lib/capture/plan.mjs): the context key leaves the width out, so one page renders a story file
 * at every width, story → state → width ascending, and a page with no work left takes half of the
 * largest width unit another page is on; any other entry is planned and handed out as before widths.
 *
 *   node --test packages/pxsig/test/capture-widths.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contextOf, planGroups, steal } from '../src/lib/capture/plan.mjs';
/** @import { PlannedEntry } from '../src/lib/capture/plan.mjs' */

const run = { viewport: /** @type {[number, number]} */ ([900, 600]), colorScheme: 'dark' };
const keyOf = (/** @type {PlannedEntry} */ e) =>
  `${contextOf(e, run).key}|${e.importPath ?? e.story ?? e.id}|${e.globals ?? ''}`;

/**
 * A width entry as the manifest writes it (lib/manifest.mjs).
 * @param {string} story
 * @param {string | null} state
 * @param {number} width
 * @returns {PlannedEntry}
 */
const wide = (story, state, width) => {
  const group = `${story}${state ? `__${state}` : ''}@dark`;
  return {
    id: `${group}-${width}`,
    story,
    importPath: `./${story.split('--')[0]}.stories.jsx`,
    colorScheme: 'dark',
    viewport: [width, 700],
    width,
    group,
  };
};

test('a width entry shares its context across widths; any other entry keeps its own key', () => {
  assert.equal(contextOf(wide('nav--main', null, 390), run).key, 'chromium|dark|700');
  assert.equal(
    contextOf(wide('nav--main', null, 1280), run).key,
    contextOf(wide('nav--main', null, 390), run).key
  );
  assert.deepEqual(contextOf(wide('nav--main', null, 390), run).vp, [390, 700], 'its own size');
  assert.equal(
    contextOf({ id: 'nav--main', viewport: [390, 700] }, run).key,
    'chromium|390x700|dark',
    'unchanged without widths'
  );
  assert.equal(contextOf({ id: 'nav--main' }, run).key, 'chromium|900x600|dark', 'run defaults');
  assert.notEqual(
    contextOf(wide('nav--main', null, 390), run).key,
    contextOf({ ...wide('nav--main', null, 390), viewport: [390, 800] }, run).key,
    'another height is another context'
  );
});

test('one group per story file: story, then state, then width ascending, from the configured order', () => {
  // The manifest writes widths in configured order (here 1280, 390, 768), states after the story.
  const widths = [1280, 390, 768];
  const entries = [
    ...widths.map((w) => wide('nav--main', null, w)),
    ...widths.map((w) => wide('nav--main', 'open', w)),
    ...widths.map((w) => wide('nav--compact', null, w)),
  ];
  const queue = planGroups(entries, keyOf);
  assert.equal(queue.length, 1, 'one page for the story file at every width');
  assert.deepEqual(
    queue[0].map((i) => entries[i].id),
    [
      'nav--main@dark-390',
      'nav--main@dark-768',
      'nav--main@dark-1280',
      'nav--main__open@dark-390',
      'nav--main__open@dark-768',
      'nav--main__open@dark-1280',
      'nav--compact@dark-390',
      'nav--compact@dark-768',
      'nav--compact@dark-1280',
    ]
  );
});

test('entries without widths are planned as before: a group per viewport, input order kept', () => {
  /** @type {PlannedEntry[]} */
  const entries = [
    { id: 'b--two', story: 'b--two', importPath: './b.jsx', viewport: [900, 600] },
    { id: 'b--one', story: 'b--one', importPath: './b.jsx', viewport: [900, 600] },
    { id: 'b--one@mobile', story: 'b--one', importPath: './b.jsx', viewport: [390, 600] },
    { id: 'a--one', story: 'a--one', importPath: './a.jsx', viewport: [900, 600] },
  ];
  assert.deepEqual(
    planGroups(entries, keyOf).map((g) => g.map((i) => entries[i].id)),
    [['b--one@mobile'], ['a--one'], ['b--two', 'b--one']],
    'groups in key order, each in input order'
  );
});

test('a page with no work left takes the back half of the largest width unit; never a unit without widths', () => {
  const entries = [
    ...[390, 768, 1280].map((w) => wide('nav--main', null, w)),
    ...[390, 768, 1280].map((w) => wide('nav--main', 'open', w)),
    ...[390, 768].map((w) => wide('nav--compact', null, w)),
    { id: 'b--one', story: 'b--one' },
    { id: 'b--two', story: 'b--two' },
    { id: 'b--three', story: 'b--three' },
  ];
  const big = [1, 2, 3, 4, 5];
  const small = [6, 7];
  const plain = [8, 9, 10];
  assert.deepEqual(steal([small, big, plain], entries), [4, 5], 'the largest width unit');
  assert.deepEqual(big, [1, 2, 3], 'which keeps its front half');
  assert.deepEqual(steal([big, small], entries), [3]);
  assert.deepEqual(steal([big, small], entries), [2], 'any width unit with 2 left');
  assert.deepEqual(steal([big, small], entries), [7]);
  assert.equal(steal([big, small, plain], entries), null, 'none with 2 left; never a plain unit');
  assert.deepEqual(plain, [8, 9, 10]);
});
