/**
 * The causes masks block an entry with (src/inspector/blocked-causes.ts): a row's
 * `masksBlocked.causes`, or for a row without them (from an engine that writes none), each reason
 * that starts as the engine words that cause.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { causesOf } from '../src/inspector/blocked-causes.ts';

const causes = [
  { code: 'container', reason: 'mask on a container: div[data-volatile]: element children div' },
  { code: 'coverage', reason: 'masks cover 62% of the capture, over 50%' },
  { code: 'root', reason: 'a mask covers the story root: #storybook-root > *' },
];
const reasons = ['changed cells 12%', ...causes.map((c) => c.reason)];

test("a row's causes: the engine's, or from its reasons when it has none; none when no mask blocks it", () => {
  assert.deepEqual(causesOf({ reasons, masksBlocked: { coverage: 0.62, causes } }), causes);
  assert.deepEqual(
    causesOf({ reasons, masksBlocked: { coverage: 0.62, root: ['#storybook-root > *'] } }),
    causes
  );
  assert.deepEqual(causesOf({ reasons }), []);
});
