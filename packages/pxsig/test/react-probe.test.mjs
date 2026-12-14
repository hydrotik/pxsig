/**
 * react-probe.test.mjs — the React probe (`perf.probe`, lib/capture/react-probe.mjs), in process on
 * fake fiber trees: commits and their times, self and total, mounts, unmounts through `deletions`,
 * why a component rendered (prop names, never values), the caps, the record's size limit, the row's
 * `perf`, its counts equal to `renders` v1 on the same commits, and the `perf.probe` setting.
 *
 *   node --test packages/pxsig/test/react-probe.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';
import {
  READ_RENDERS,
  RESET_RENDERS,
  reactHook,
  rowRenders,
} from '../src/lib/capture/react-hook.mjs';
import {
  KEEP,
  MAX_BYTES,
  NAME_CHARS,
  PROBE_MARK,
  READ_PROBE,
  perfFile,
  perfRecord,
  reactProbe,
  rowPerf,
  writePerf,
} from '../src/lib/capture/react-probe.mjs';
import { perfProbe, reactSettings } from '../src/lib/react/config.mjs';
import { buildRow } from '../src/lib/rows.mjs';
import { tempDir } from './fixture.mjs';
/** @import { HookFiber, RenderRead } from '../src/types/react.js' */
/** @import { ProbeRead } from '../src/types/perf.js' */

const g = /** @type {{ window?: unknown }} */ (globalThis);

/** A fresh page: no hook, no probe; then both, as the init scripts run, and React injected. */
function page(build = 'development') {
  g.window = {};
  reactHook();
  reactProbe();
  const hook = /** @type {NonNullable<Window['__REACT_DEVTOOLS_GLOBAL_HOOK__']>} */ (
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__
  );
  /** @type {NonNullable<typeof hook.inject>} */ (hook.inject)({
    bundleType: build === 'development' ? 1 : 0,
    reconcilerVersion: '19.2.0',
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
beforeEach(() => {
  g.window = undefined;
});

/**
 * A fiber. `kids` are linked as child and siblings.
 * @param {number} tag
 * @param {unknown} type
 * @param {Partial<HookFiber>} [x]
 * @param {HookFiber[]} [kids]
 * @returns {HookFiber}
 */
function fiber(tag, type, x = {}, kids = []) {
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
    ...x,
  };
  kids.forEach((k, i) => (k.sibling = kids[i + 1] ?? null));
  return f;
}
const App = { name: 'App' };
const Item = { name: 'Item' };
const Leaf = { name: 'Leaf' };
const Reader = { name: 'Reader' };
const effect = () => ({ create() {}, deps: [] });
/** A state hook holding `n`, then an effect (a fresh object every render: never a cause). */
const hooks = (/** @type {number} */ n) => ({
  memoizedState: n,
  queue: {},
  next: { memoizedState: effect(), queue: null, next: null },
});
/** A worked fiber: rendered again in this commit, against `alt`. */
const again = (/** @type {HookFiber} */ alt, /** @type {Partial<HookFiber>} */ x = {}) => {
  const f = fiber(alt.tag, alt.type, { ...x, alternate: alt, flags: 1 });
  alt.alternate = f;
  return f;
};

/**
 * Mount (App > div > Item a, Item b, Item c > Leaf, Reader), an interaction that changes Item a's
 * label, keeps Item b's props equal, removes Item c and changes Reader's context, and a commit
 * after the capture.
 */
function scenario(build = 'development') {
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

test('commits, phases and times; mounts, unmounts through deletions; why, by name only', () => {
  const { read } = scenario();
  assert.equal(read.build, 'development');
  assert.equal(read.react, '19.2.0');
  assert.equal(read.broken, false);
  assert.deepEqual(
    read.commits.map((c) => [c.phase, c.dur, c.rendered, c.mounted, c.unmounted]),
    [
      ['mount', 3, 6, 6, 0],
      ['interaction', 2, 4, 0, 2],
      ['after', null, 1, 0, 0],
    ]
  );
  assert.ok(read.commits.every((c, i) => c.t >= 0 && (i === 0 || c.t >= read.commits[i - 1].t)));
  assert.deepEqual(Object.keys(read.marks), ['start', 'interaction', 'capture']);
  const rec = perfRecord(read, { settled: true, concurrency: 3 });
  /** @param {string} name */
  const comp = (name) => rec.components.find((c) => c.name === name);
  assert.deepEqual(comp('Item'), {
    name: 'Item',
    ours: null,
    instances: 3,
    mounts: 3,
    unmounts: 1,
    renders: 5,
    self: 5,
    total: 5.5,
    // Item a's label changed; Item b rendered with equal props: its parent's doing.
    why: { props: 1, state: 0, context: 0, hooks: 0, parent: 1 },
    whyKeys: ['label'],
    compiled: false,
  });
  assert.deepEqual(comp('Leaf'), { ...comp('Leaf'), mounts: 1, unmounts: 1, renders: 1 });
  // The state hook changed twice; the effect after it never counts.
  assert.deepEqual(comp('App')?.why, { props: 0, state: 2, context: 0, hooks: 0, parent: 0 });
  assert.deepEqual(comp('Reader')?.why, { props: 0, state: 0, context: 1, hooks: 0, parent: 0 });
  // By self time: Item (5), App (1), then Reader and Leaf (0.5 each), Reader rendering more.
  assert.deepEqual(
    rec.components.map((c) => c.name),
    ['Item', 'App', 'Reader', 'Leaf']
  );
  // A span per render; start is React's actualStartTime from the window's start.
  assert.equal(rec.spans.length, 11);
  assert.deepEqual(rec.spans[0], { c: 1, commit: 0, start: 1, self: 0.5, total: 4.75 });
  assert.deepEqual(
    rec.spans.filter((s) => s.commit === 1).map((s) => rec.components[s.c].name),
    ['App', 'Item', 'Item', 'Reader']
  );
  assert.equal(rec.window.settled, read.commits[1].t);
  assert.deepEqual(rec.env, { build: 'development', react: '19.2.0', samples: 0, concurrency: 3 });
  assert.equal(rec.truncated, undefined);
  // Names only: no prop value reaches the record.
  assert.doesNotMatch(JSON.stringify(rec), /SECRET/);
});

test('the row: counts before the capture, React time per phase; equal to renders v1', () => {
  const { mountRead, second, read } = scenario();
  const row = rowPerf(perfRecord(read, { settled: true }), true);
  assert.deepEqual(row, {
    v: 1,
    counts: {
      mount: { commits: 1, rendered: 6, mounted: 6, excess: 0 },
      interaction: { commits: 1, rendered: 4 },
      unmounted: 2,
    },
    settled: true,
    ms: { mount: 3, interaction: 2 },
  });
  // renders v1 from the same commits: the same numbers.
  const v1 = /** @type {NonNullable<ReturnType<typeof rowRenders>>} */ (
    rowRenders(mountRead, second)
  );
  const counts = row?.counts;
  assert.deepEqual(v1.mount, {
    commits: counts?.mount.commits,
    rendered: counts?.mount.rendered,
    mounted: counts?.mount.mounted,
  });
  assert.deepEqual(v1.interaction, counts?.interaction);
  // A production build: no durations, spans are point markers at their commit's time.
  const prod = scenario('production');
  const rec = perfRecord(prod.read, { settled: false });
  assert.equal(rec.components[0].self, null);
  assert.ok(rec.spans.every((s) => s.self === null && s.total === null));
  assert.equal(rec.spans[0].start, prod.read.commits[0].t);
  const prow = rowPerf(rec, false);
  assert.equal(prow?.ms, undefined);
  assert.equal(prow?.settled, false);
  assert.equal(prow?.counts?.interaction, undefined);
  // No React renderer on the page reads null; no probe reads undefined.
  g.window = {};
  reactHook();
  reactProbe();
  assert.equal(READ_PROBE(), null);
  g.window = {};
  reactHook();
  assert.equal(READ_PROBE(), undefined);
  assert.equal(rowPerf(null, false), null);
  assert.equal(rowPerf(undefined, false), undefined);
  // The row carries it when it was read, and only then.
  const m = { defaultMode: 'light' };
  assert.equal('perf' in buildRow({ id: 'a--b' }, { pass: true }, { ms: 1 }, null, m), false);
  assert.deepEqual(
    buildRow({ id: 'a--b' }, { pass: true }, { ms: 1, perf: row }, null, m).perf,
    row
  );
});

test('caps: 500 commits, 2,000 spans, 8 prop names, 200 components; at most 256 KB', () => {
  const { commit } = page();
  const types = Array.from({ length: 250 }, (_, i) => ({ name: `C${String(i).padStart(3, '0')}` }));
  const kids = () => types.map((type) => fiber(0, type));
  let root = fiber(0, App, {}, kids());
  commit(fiber(3, null, {}, [root]));
  for (let i = 1; i < 600; i++) {
    // App renders with ten changed props each time, nothing under it.
    const props = Object.fromEntries(Array.from({ length: 10 }, (_, k) => [`p${k}`, i]));
    const next = again(root, { memoizedProps: props });
    next.child = root.child;
    commit(fiber(3, null, {}, [next]));
    root = next;
  }
  // Eight more commits, each mounting the 250 components again.
  for (let i = 0; i < 8; i++) commit(fiber(3, null, {}, kids()));
  const read = /** @type {ProbeRead} */ (READ_PROBE());
  assert.equal(read.commits.length, 500);
  assert.equal(read.dropped.commits, 108);
  assert.equal(read.totals.mount?.commits, 608);
  // 251 + 599 + 2,000 renders.
  assert.equal(read.spans.length, 2000);
  assert.equal(read.dropped.spans, 850);
  const rec = perfRecord(read, { settled: true });
  assert.equal(rec.truncated, true);
  assert.equal(rec.components.length, KEEP);
  // No durations: by renders (App, then C000…C198), the other 51 folded.
  assert.equal(rec.components[0].name, 'App');
  assert.equal(rec.components[0].self, null);
  assert.deepEqual(rec.folded, { components: 51, renders: 459, mounts: 459, unmounts: 0 });
  const app = rec.components[0];
  assert.equal(app.whyKeys.length, 8);
  assert.equal(app.why.props, 599);
  // Folded components' spans are left out.
  assert.ok(rec.spans.every((s) => s.c < KEEP));
  assert.ok(rec.spans.length < 2000);
  // Names are cut at 120 characters; past the size limit spans, then commits, are halved.
  /** @type {ProbeRead} */
  const long = { ...read, names: read.names.map(([n, x]) => [n.padEnd(2000, 'x'), x]) };
  const cut = perfRecord(long, { settled: true });
  assert.ok(cut.components.every((c) => c.name.length === NAME_CHARS));
  assert.ok(Buffer.byteLength(JSON.stringify(cut)) <= MAX_BYTES);
  const small = perfRecord(read, { settled: true, maxBytes: 40000 });
  const size = Buffer.byteLength(JSON.stringify(small));
  assert.ok(size <= 40000, `${size} bytes`);
  assert.equal(small.spans.length, 0);
  assert.ok(small.commits.length < 500 && small.commits.length > 0);
});

test('a fiber the probe cannot read: the probe stops, render counting goes on, React never sees it', () => {
  const { commit } = page();
  const bad = fiber(0, Item);
  const good = fiber(0, Leaf);
  const root = fiber(0, App, {}, [good]);
  commit(fiber(3, null, {}, [root]));
  const next = again(good);
  Object.defineProperty(next, 'memoizedProps', {
    get() {
      throw new Error('internals changed');
    },
  });
  const app2 = again(root);
  app2.child = next;
  next.sibling = bad;
  assert.doesNotThrow(() => commit(fiber(3, null, {}, [app2])));
  const read = /** @type {ProbeRead} */ (READ_PROBE());
  assert.equal(read.broken, true);
  const counts = /** @type {RenderRead} */ (READ_RENDERS());
  assert.equal(window.__pxsigRenders?.broken, false);
  assert.deepEqual(counts.phase, { commits: 2, rendered: 5, mounted: 3 });
  const row = rowPerf(perfRecord(read, { settled: true }), false);
  assert.deepEqual(row, { v: 1, counts: null, settled: true, broken: true });
});

test('writePerf: the record beside the PNG, an older one removed when nothing was read', (t) => {
  const dir = tempDir('react-probe', t);
  const png = join(dir, 'button--primary.png');
  assert.equal(perfFile(png), join(dir, 'button--primary.perf.json'));
  const { read } = scenario();
  const row = writePerf(png, read, { settled: true, interaction: true, concurrency: 2 });
  assert.equal(row?.counts?.mount.rendered, 6);
  const rec = JSON.parse(readFileSync(perfFile(png), 'utf8'));
  assert.equal(rec.v, 1);
  assert.equal(rec.env.concurrency, 2);
  assert.equal(writePerf(png, undefined, { settled: true, interaction: false }), undefined);
  assert.equal(existsSync(perfFile(png)), false);
  writeFileSync(perfFile(png), '{}');
  assert.equal(writePerf(png, null, { settled: true, interaction: false }), null);
  assert.equal(existsSync(perfFile(png)), false);
});

test('perf.probe: off by default, turns render counting on, off with React; bad values warn', () => {
  /** @type {string[]} */
  const lines = [];
  const warn = (/** @type {string} */ l) => lines.push(l);
  const s = (/** @type {Record<string, unknown>} */ config, env = {}) =>
    reactSettings(config, { env, warn });
  assert.deepEqual(perfProbe(undefined), { probe: false, problem: null });
  assert.deepEqual(perfProbe({}), { probe: false, problem: null });
  assert.deepEqual(s({}), { off: null, renders: false });
  assert.deepEqual(s({ perf: { probe: true } }), { off: null, renders: true });
  // react.renders is its older name: either one on turns both on.
  assert.deepEqual(s({ react: { renders: true }, perf: { probe: false } }), {
    off: null,
    renders: true,
  });
  assert.deepEqual(s({ react: false, perf: { probe: true } }), {
    off: 'react: false',
    renders: false,
  });
  assert.deepEqual(s({ perf: { probe: true } }, { PXSIG_REACT: 'off' }), {
    off: 'PXSIG_REACT=off',
    renders: false,
  });
  assert.equal(lines.length, 0);
  assert.deepEqual(s({ perf: { probe: 'yes' } }), { off: null, renders: false });
  assert.deepEqual(s({ perf: true }), { off: null, renders: false });
  assert.deepEqual(lines, [
    '[pxsig] perf.probe must be true or false: the React probe is off for this run',
    '[pxsig] perf must be an object: the React probe is off for this run',
  ]);
});
