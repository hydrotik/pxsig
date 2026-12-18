/**
 * react-probe-helpers.mjs — fake fiber trees for the React probe's in-process tests: a page (the
 * hook and the probe on a bare `window`, React injected), fibers in React 18+'s shape (or 17's, with
 * no `deletions`), and the mount, interaction and after-capture scenario they share.
 */
import { READ_RENDERS, RESET_RENDERS, reactHook } from '../src/lib/capture/react-hook.mjs';
import { PROBE_MARK, READ_PROBE, reactProbe } from '../src/lib/capture/react-probe.mjs';
/** @import { HookFiber, RenderRead } from '../src/types/react.js' */
/** @import { ProbeRead } from '../src/types/perf.js' */

export const g = /** @type {{ window?: unknown }} */ (globalThis);

/**
 * A fresh page: no hook, no probe; then both, as the init scripts run, and React injected.
 * @param {'development' | 'production'} [build]
 * @param {string} [version]
 */
export function page(build = 'development', version = '19.2.0') {
  g.window = {};
  reactHook();
  reactProbe();
  const hook = /** @type {NonNullable<Window['__REACT_DEVTOOLS_GLOBAL_HOOK__']>} */ (
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__
  );
  /** @type {NonNullable<typeof hook.inject>} */ (hook.inject)({
    bundleType: build === 'development' ? 1 : 0,
    reconcilerVersion: version,
  });
  RESET_RENDERS();
  const start = /** @type {NonNullable<Window['__pxsigProbe']>} */ (window.__pxsigProbe).start;
  /** @param {HookFiber} root */
  const commit = (root) =>
    /** @type {NonNullable<typeof hook.onCommitFiberRoot>} */ (hook.onCommitFiberRoot)(1, {
      current: root,
    });
  return { commit, start };
}

/**
 * A fiber, in React 18 and later's shape (`deletions: null`). `kids` are linked as child and
 * siblings.
 * @param {number} tag
 * @param {unknown} type
 * @param {Partial<HookFiber>} [x]
 * @param {HookFiber[]} [kids]
 * @returns {HookFiber}
 */
export function fiber(tag, type, x = {}, kids = []) {
  /** @type {HookFiber} */
  const f = {
    tag,
    flags: 0,
    type,
    elementType: type,
    alternate: null,
    child: kids[0] ?? null,
    sibling: null,
    memoizedProps: {},
    memoizedState: null,
    deletions: null,
    ...x,
  };
  kids.forEach((k, i) => (k.sibling = kids[i + 1] ?? null));
  return f;
}
export const App = { name: 'App' };
export const Item = { name: 'Item' };
export const Leaf = { name: 'Leaf' };
export const Reader = { name: 'Reader' };
export const effect = () => ({ create() {}, deps: [] });
/** A state hook holding `n`, then an effect (a fresh object every render: never a cause). */
export const hooks = (/** @type {number} */ n) => ({
  memoizedState: n,
  queue: {},
  next: { memoizedState: effect(), queue: null, next: null },
});
/** A worked fiber: rendered again in this commit, against `alt`. */
export const again = (/** @type {HookFiber} */ alt, /** @type {Partial<HookFiber>} */ x = {}) => {
  const f = fiber(alt.tag, alt.type, { ...x, alternate: alt, flags: 1 });
  alt.alternate = f;
  return f;
};

/**
 * Mount (App > div > Item a, Item b, Item c > Leaf, Reader), an interaction that changes Item a's
 * label, keeps Item b's props equal, removes Item c and changes Reader's context, and a commit
 * after the capture.
 * @param {'development' | 'production'} [build]
 */
export function scenario(build = 'development') {
  const { commit, start } = page(build);
  const t = (/** @type {number} */ ms) =>
    build === 'development' ? { actualStartTime: start + ms } : {};
  const d = (/** @type {number} */ self, /** @type {number} */ total) =>
    build === 'development' ? { selfBaseDuration: self, actualDuration: total } : {};
  const leaf = fiber(0, Leaf, { ...t(4), ...d(0.5, 0.5) });
  const a = fiber(0, Item, { memoizedProps: { label: 'SECRET-a' }, ...t(2), ...d(1, 1) });
  const b = fiber(0, Item, { memoizedProps: { label: 'b' }, ...t(3), ...d(1, 1) });
  const c = fiber(0, Item, { memoizedProps: { label: 'c' }, ...t(3.5), ...d(1, 1.5) }, [leaf]);
  const reader = fiber(0, Reader, {
    dependencies: { firstContext: { memoizedValue: 'light', next: null } },
    ...t(5),
    ...d(0.25, 0.25),
  });
  const div = fiber(5, 'div', {}, [a, b, c, reader]);
  const app = fiber(0, App, { memoizedState: hooks(0), ...t(1), ...d(0.5, 4.75) }, [div]);
  commit(fiber(3, null, build === 'development' ? { actualDuration: 3 } : {}, [app]));
  const mountRead = /** @type {RenderRead} */ (READ_RENDERS());
  PROBE_MARK('interaction');
  const a2 = again(a, { memoizedProps: { label: 'SECRET-A' }, ...t(12), ...d(1, 1) });
  const b2 = again(b, { memoizedProps: { label: 'b' }, ...t(13), ...d(1, 1) });
  const reader2 = again(reader, {
    dependencies: { firstContext: { memoizedValue: 'dark', next: null } },
    ...t(14),
    ...d(0.25, 0.25),
  });
  const div2 = fiber(5, 'div', { alternate: div, deletions: [c] }, [a2, b2, reader2]);
  const app2 = again(app, { memoizedState: hooks(1), ...t(11), ...d(0.5, 2.75) });
  app2.child = div2;
  commit(fiber(3, null, build === 'development' ? { actualDuration: 2 } : {}, [app2]));
  const second = /** @type {RenderRead} */ (READ_RENDERS());
  PROBE_MARK('capture');
  // After the capture: App renders again, nothing under it.
  const app3 = again(app2, { memoizedState: hooks(2) });
  app3.child = div2;
  commit(fiber(3, null, {}, [app3]));
  return { mountRead, second, read: /** @type {ProbeRead} */ (READ_PROBE()) };
}
