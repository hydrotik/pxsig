// lib/entry-id.mjs: the one entry-id module answers exactly as the copies it replaced did, on every
// id form (bare, state, mode, state + mode, a width in the mode) and on ids that must be refused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ENTRY_ID,
  isEntryId,
  isStoryId,
  STORY_ID,
  storyOf,
  widthEntryId,
  withoutMode,
} from '../src/lib/entry-id.mjs';

// The patterns as they were copied before this module (tools/context.mjs, lib/prune.mjs,
// lib/rejections.mjs, lib/gate-report.mjs, serve/*.mjs, lib/repair/register.mjs, …).
const OLD_ID = /^[a-z0-9-]+--[a-z0-9-]+(__[a-z0-9-]+)?(@[a-z0-9-]+)?$/;
const OLD_STORY = /^[a-z0-9-]+--[a-z0-9-]+$/;
/** @param {unknown} id */
const oldStoryOf = (id) => String(id).replace(/(__[^@]+)?(@.+)?$/, '');
/** @param {string} id */
const oldWithoutMode = (id) => id.replace(/@[a-z0-9-]+$/, '');

/** [id, is an entry id, its story, without its mode] @type {[string, boolean, string, string][]} */
const TABLE = [
  ['button--primary', true, 'button--primary', 'button--primary'],
  ['button--primary__hover', true, 'button--primary', 'button--primary__hover'],
  ['button--primary@dark', true, 'button--primary', 'button--primary'],
  ['button--primary__hover@dark', true, 'button--primary', 'button--primary__hover'],
  ['button--primary@mobile', true, 'button--primary', 'button--primary'],
  ['button--primary@dark-390', true, 'button--primary', 'button--primary'],
  ['menu--default__open@dark-390', true, 'menu--default', 'menu--default__open'],
  [
    'forms-input--with-label-2__focus-visible@high-contrast',
    true,
    'forms-input--with-label-2',
    'forms-input--with-label-2__focus-visible',
  ],
  ['a--b', true, 'a--b', 'a--b'],
  ['a---b', true, 'a---b', 'a---b'],
  // refused
  ['', false, '', ''],
  ['button', false, 'button', 'button'],
  ['Button--primary', false, 'Button--primary', 'Button--primary'],
  ['button--primary@', false, 'button--primary@', 'button--primary@'],
  ['button--primary__', false, 'button--primary__', 'button--primary__'],
  ['button--primary@dark@light', false, 'button--primary', 'button--primary@dark'],
  ['button--primary@dark__hover', false, 'button--primary', 'button--primary@dark__hover'],
  ['button--primary__a__b', false, 'button--primary', 'button--primary__a__b'],
  ['../button--primary', false, '../button--primary', '../button--primary'],
  ['button--primary/x', false, 'button--primary/x', 'button--primary/x'],
  ['button--primary\n', false, 'button--primary\n', 'button--primary\n'],
  ['button--primary@DARK', false, 'button--primary', 'button--primary@DARK'],
  ['button--primary @dark', false, 'button--primary ', 'button--primary '],
];

test('ENTRY_ID and isEntryId match the old pattern on every id', () => {
  assert.equal(ENTRY_ID.source, OLD_ID.source);
  assert.equal(ENTRY_ID.flags, OLD_ID.flags);
  for (const [id, ok] of TABLE) {
    assert.equal(ENTRY_ID.test(id), OLD_ID.test(id), id);
    assert.equal(isEntryId(id), OLD_ID.test(id), id);
    assert.equal(isEntryId(id), ok, id);
  }
});

test('isEntryId refuses what is not a string, as the typeof guards did', () => {
  for (const v of [undefined, null, 1, {}, ['button--primary']]) assert.equal(isEntryId(v), false);
});

test('STORY_ID and isStoryId match the old story pattern', () => {
  assert.equal(STORY_ID.source, OLD_STORY.source);
  for (const [id] of TABLE) {
    assert.equal(STORY_ID.test(id), OLD_STORY.test(id), id);
    assert.equal(isStoryId(id), OLD_STORY.test(id), id);
  }
  assert.equal(isStoryId(undefined), false);
});

test('storyOf strips the state and mode as before', () => {
  for (const [id, , story] of TABLE) {
    assert.equal(storyOf(id), oldStoryOf(id), id);
    assert.equal(storyOf(id), story, id);
  }
  assert.equal(storyOf(undefined), oldStoryOf(undefined));
});

test('withoutMode strips only the mode as before', () => {
  for (const [id, , , bare] of TABLE) {
    assert.equal(withoutMode(id), oldWithoutMode(id), id);
    assert.equal(withoutMode(id), bare, id);
  }
});

test('widthEntryId names the mode, the default too, and its id is an entry id of its story', () => {
  for (const [story, state, mode, width, id, group] of /** @type {const} */ ([
    ['button--primary', null, 'dark', 390, 'button--primary@dark-390', 'button--primary@dark'],
    [
      'menu--default',
      'open',
      'dark',
      390,
      'menu--default__open@dark-390',
      'menu--default__open@dark',
    ],
    ['a--b', undefined, 'default', 1280, 'a--b@default-1280', 'a--b@default'],
  ])) {
    assert.deepEqual(widthEntryId(story, state, mode, width), { id, group });
    assert.equal(isEntryId(id), true, id);
    assert.equal(isEntryId(group), true, group);
    assert.equal(storyOf(id), story, id);
  }
});
