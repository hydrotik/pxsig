/**
 * react-hook-unmount.test.mjs — the render-counting hook (lib/capture/react-hook.mjs) leaves out
 * the commit that empties a root: Storybook tearing a story down before a switch or a remount
 * (a width suite remounts at every width). So a story's `mount.commits` after a remount is what a
 * fresh page counts. In process: the hook is called as React's DevTools hook is, on a stand-in
 * `window`.
 *
 *   node --test packages/pxsig/test/react-hook-unmount.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { READ_RENDERS, RESET_RENDERS, reactHook } from '../src/lib/capture/react-hook.mjs';

test('the commit that empties a root is not counted; the mount after it is', (t) => {
  const g = /** @type {Record<string, unknown>} */ (globalThis);
  const had = Object.hasOwn(g, 'window');
  const saved = g.window;
  g.window = {};
  t.after(() => {
    if (had) g.window = saved;
    else delete g.window;
  });
  reactHook();
  const hook = /** @type {any} */ (g.window).__REACT_DEVTOOLS_GLOBAL_HOOK__;
  hook.inject({ bundleType: 1, reconcilerVersion: '19.0.0' });
  const Story = function Story() {};
  /** A root showing one component, mounted in this commit. */
  const mounted = () => ({
    current: {
      tag: 3,
      flags: 0,
      alternate: {},
      child: { tag: 0, type: Story, flags: 1, alternate: null },
    },
  });
  hook.onCommitFiberRoot(1, mounted());
  RESET_RENDERS();
  // The remount: Storybook unmounts the story (the root's child is gone), then mounts it again.
  hook.onCommitFiberRoot(1, { current: { tag: 3, flags: 0, alternate: {}, child: null } });
  hook.onCommitFiberRoot(1, mounted());
  const read = /** @type {NonNullable<ReturnType<typeof READ_RENDERS>>} */ (READ_RENDERS());
  assert.deepEqual(read.phase, { commits: 1, rendered: 1, mounted: 1 });
});
