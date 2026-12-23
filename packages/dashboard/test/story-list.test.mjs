/**
 * When the Review list keeps how much of it is shown (src/parts/story-list.ts, StoryGrid): the
 * same entries in the same order, even as new row objects (a decision, fresh data for them).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sameIds } from '../src/parts/story-list.ts';

const rows = (/** @type {string[]} */ ids) => ids.map((id) => ({ id }));

test('sameIds: the same ids in the same order, whatever the row objects', () => {
  const a = rows(['a', 'b', 'c']);
  assert.equal(sameIds(a, a), true);
  assert.equal(sameIds(a, rows(['a', 'b', 'c'])), true);
  assert.equal(sameIds([], []), true);
});

test('sameIds: another entry, one fewer or another order is another list', () => {
  const a = rows(['a', 'b', 'c']);
  assert.equal(sameIds(a, rows(['a', 'b', 'd'])), false);
  assert.equal(sameIds(a, rows(['a', 'b'])), false);
  assert.equal(sameIds(a, rows(['a', 'c', 'b'])), false);
});
