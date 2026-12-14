/**
 * react-probe-limits.test.mjs — the React probe at its edges, in process on fake fiber trees:
 * React 17's fibers (no `deletions`: unmounts unknown, never 0), the row's counts taken at the
 * same moments as `renders` v1 (equal even when React commits between the count and the capture),
 * `settled` past the 500-commit cap, the unmount limit (only unmounts unknown), the 256 KB limit
 * with long names and prop names, and a probe that fails at a commit's end (render counting goes on).
 *
 *   node --test packages/pxsig/test/react-probe-limits.test.mjs
 */
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { READ_RENDERS, rowRenders } from '../src/lib/capture/react-hook.mjs';
import {
  MAX_BYTES,
  NAME_CHARS,
  PROBE_MARK,
  READ_PROBE,
  perfRecord,
  rowPerf,
} from '../src/lib/capture/react-probe.mjs';
import { App, Item, Leaf, again, fiber, g, page } from './react-probe-helpers.mjs';
/** @import { HookFiber, RenderRead } from '../src/types/react.js' */
/** @import { ProbeRead } from '../src/types/perf.js' */

beforeEach(() => {
  g.window = undefined;
});

const probe = () => /** @type {NonNullable<Window['__pxsigProbe']>} */ (window.__pxsigProbe);

/** React 17's shape: the same fiber with no `deletions` field. */
const old = (/** @type {HookFiber} */ f) => {
  delete f.deletions;
  return f;
};

test('React 17 (no deletions on its fibers): unmounts are unknown, never 0', () => {
  const { commit } = page('development', '17.0.2');
  const leaf = old(fiber(0, Leaf));
  const b = old(fiber(0, Item));
  const app = old(fiber(0, App, {}, [leaf, b]));
  commit(old(fiber(3, null, {}, [app])));
  // React 17 removes `b` through its effect list, which the probe does not read.
  const app2 = old(again(app));
  app2.child = old(again(leaf));
  commit(old(fiber(3, null, {}, [app2])));
  const read = /** @type {ProbeRead} */ (READ_PROBE());
  assert.equal(read.unmountsUnknown, true);
  const rec = perfRecord(read, { settled: true });
  assert.equal(rec.unmountsUnknown, true);
  assert.ok(rec.components.every((c) => c.unmounts === null));
  assert.ok(rec.commits.every((c) => c.unmounted === null));
  const row = rowPerf(rec, false);
  assert.equal(row?.counts?.unmounted, null);
  // Everything else is still counted.
  assert.deepEqual(row?.counts?.mount, { commits: 0, rendered: 0, mounted: 0, excess: 0 });
  READ_RENDERS();
  const after = rowPerf(
    perfRecord(/** @type {ProbeRead} */ (READ_PROBE()), { settled: true }),
    false
  );
  assert.deepEqual(after?.counts?.mount, { commits: 2, rendered: 5, mounted: 3, excess: 2 });
  assert.equal(after?.counts?.unmounted, null);
});

test('the row counts at the moments render counting reads: equal to renders v1 when React commits before the capture', () => {
  const { commit } = page();
  const leaf = fiber(0, Leaf);
  const app = fiber(0, App, {}, [leaf]);
  commit(fiber(3, null, {}, [app]));
  const first = /** @type {RenderRead} */ (READ_RENDERS());
  // A commit between the mount count and the interaction's start (a late effect).
  let cur = again(app);
  cur.child = leaf;
  commit(fiber(3, null, {}, [cur]));
  PROBE_MARK('interaction');
  const next = again(cur);
  next.child = again(leaf);
  commit(fiber(3, null, {}, [next]));
  const second = /** @type {RenderRead} */ (READ_RENDERS());
  // A commit between the interaction's count and the screenshot (a ResizeObserver's set-state).
  cur = again(next);
  cur.child = next.child;
  commit(fiber(3, null, {}, [cur]));
  PROBE_MARK('capture');
  const row = rowPerf(perfRecord(/** @type {ProbeRead} */ (READ_PROBE()), { settled: true }), true);
  const v1 = /** @type {NonNullable<ReturnType<typeof rowRenders>>} */ (rowRenders(first, second));
  assert.deepEqual(v1.mount, { commits: 1, rendered: 2, mounted: 2 });
  assert.deepEqual(
    {
      commits: row?.counts?.mount.commits,
      rendered: row?.counts?.mount.rendered,
      mounted: row?.counts?.mount.mounted,
    },
    v1.mount
  );
  assert.deepEqual(row?.counts?.interaction, v1.interaction);
  assert.deepEqual(v1.interaction, { commits: 2, rendered: 3 });
});

test('settled is the last commit before the capture, past the 500-commit cap', () => {
  let now = 0;
  const real = performance.now;
  performance.now = () => now;
  try {
    const { commit } = page();
    let app = fiber(0, App);
    commit(fiber(3, null, {}, [app]));
    for (let i = 1; i < 600; i++) {
      now = i;
      const next = again(app);
      commit(fiber(3, null, {}, [next]));
      app = next;
    }
    READ_RENDERS();
    PROBE_MARK('capture');
    const read = /** @type {ProbeRead} */ (READ_PROBE());
    assert.equal(read.commits.length, 500);
    assert.equal(perfRecord(read, { settled: true }).window.settled, 599);
  } finally {
    performance.now = real;
  }
});

test('the unmount limit: only unmounts are unknown, every other count stays exact', () => {
  const { commit } = page();
  const gone = fiber(0, Item);
  const app = fiber(0, App, {}, [gone]);
  commit(fiber(3, null, {}, [app]));
  READ_RENDERS();
  // The removed subtree holds 200,001 fibers, more than the probe walks for unmounts.
  /** @type {HookFiber | null} */
  let chain = null;
  for (let i = 0; i < 200001; i++) chain = fiber(5, 'div', {}, chain ? [chain] : []);
  gone.child = chain;
  const app2 = again(app, { deletions: [gone] });
  commit(fiber(3, null, {}, [app2]));
  const counts = /** @type {RenderRead} */ (READ_RENDERS());
  const read = /** @type {ProbeRead} */ (READ_PROBE());
  assert.equal(read.over, false);
  assert.equal(read.unmountsUnknown, true);
  const rec = perfRecord(read, { settled: true });
  assert.equal(rec.over, undefined);
  const row = rowPerf(rec, false);
  assert.deepEqual(row?.counts?.mount, { commits: 1, rendered: 2, mounted: 2, excess: 0 });
  assert.equal(row?.counts?.unmounted, null);
  assert.deepEqual(counts.phase, { commits: 1, rendered: 1, mounted: 0 });
});

test('the unmount limit is per window: small removals that add up past 200,000 fibers trip it', () => {
  const { commit } = page();
  /** @param {number} n */
  const subtree = (n) => {
    /** @type {HookFiber | null} */
    let chain = null;
    for (let i = 0; i < n; i++) chain = fiber(5, 'div', {}, chain ? [chain] : []);
    return chain;
  };
  let app = fiber(0, App);
  commit(fiber(3, null, {}, [app]));
  // Two renders, each removing a subtree of 100,001 fibers: neither is past the limit alone.
  for (let i = 0; i < 2; i++) {
    const gone = fiber(0, Item, {}, [/** @type {HookFiber} */ (subtree(100000))]);
    const next = again(app, { deletions: [gone] });
    commit(fiber(3, null, {}, [next]));
    app = next;
    if (i === 0) assert.equal(/** @type {ProbeRead} */ (READ_PROBE()).unmountsUnknown, false);
  }
  assert.equal(/** @type {ProbeRead} */ (READ_PROBE()).unmountsUnknown, true);
});

test('at most 256 KB with long names and prop names: names cut, then components folded', () => {
  const { commit } = page();
  const types = Array.from({ length: 400 }, (_, i) => ({ name: `C${i}`.padEnd(2000, 'x') }));
  const keys = (/** @type {number} */ v) =>
    Object.fromEntries(Array.from({ length: 8 }, (_, k) => [`k${k}`.padEnd(2000, 'y'), v]));
  const first = types.map((type) => fiber(0, type, { memoizedProps: keys(0) }));
  commit(fiber(3, null, {}, [fiber(0, App, {}, first)]));
  const root = fiber(
    0,
    App,
    {},
    first.map((f) => again(f, { memoizedProps: keys(1) }))
  );
  commit(fiber(3, null, {}, [root]));
  READ_RENDERS();
  const rec = perfRecord(/** @type {ProbeRead} */ (READ_PROBE()), { settled: true });
  const size = Buffer.byteLength(JSON.stringify(rec));
  assert.ok(size <= MAX_BYTES, `${size} bytes`);
  assert.ok(rec.components.every((c) => c.whyKeys.every((k) => k.length <= NAME_CHARS)));
  assert.ok(rec.components.every((c) => c.name.length <= NAME_CHARS));
  const folded = /** @type {NonNullable<typeof rec.folded>} */ (rec.folded);
  assert.equal(rec.components.length + folded.components, 401);
});

test('a probe that fails at a commit’s end stops; render counting goes on unchanged', () => {
  const { commit } = page();
  commit(fiber(3, null, {}, [fiber(0, App, {}, [fiber(0, Leaf)])]));
  // Totals the probe cannot write to: its end() throws.
  probe().totals = Object.freeze({});
  commit(fiber(3, null, {}, [fiber(0, App)]));
  assert.equal(probe().broken, true);
  assert.equal(window.__pxsigRenders?.broken, false);
  const counts = /** @type {RenderRead} */ (READ_RENDERS());
  assert.deepEqual(counts.phase, { commits: 2, rendered: 3, mounted: 3 });
  const row = rowPerf(
    perfRecord(/** @type {ProbeRead} */ (READ_PROBE()), { settled: true }),
    false
  );
  assert.equal(row?.broken, true);
});
