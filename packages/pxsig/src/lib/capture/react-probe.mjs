/**
 * The React probe (`perf.probe`, or its older name `react.renders`): beside render counting
 * (react-hook.mjs), it records each commit, every component that rendered in it and why, the
 * components unmounted, and a span per render for a timeline, during the same render pxsig takes
 * the screenshot from (owner decision P5: one capture moment, one record).
 *
 * `reactProbe` is an init script beside `reactHook`: the hook's walk of each commit hands it every
 * fiber it visits, so the probe adds no walk of its own. It reads names only, never values, sends
 * nothing anywhere and never throws into React: on any error it sets `broken` and stops.
 * `perfRecord` turns what it read into `<id>.perf.json` and `rowPerf` into a check row's `perf`
 * (docs/spec.md "Performance record").
 */
import { rmSync, writeFileSync } from 'node:fs';
/** @import { Page } from 'playwright' */
/** @import { HookContextItem, HookFiber } from '../../types/react.js' */
/** @import { PerfComponent, PerfRecord, PerfRow, ProbeName, ProbeRead, ProbeState, Unknowable } from '../../types/perf.js' */

/** Components kept by name in a record; the rest are folded. */
export const KEEP = 200;
/** The largest record written, in bytes; past it spans, then commits, then components are left out. */
export const MAX_BYTES = 256 * 1024;
/** A component or prop name in a record, at most this many characters (a long one is cut). */
export const NAME_CHARS = 120;

/**
 * The init script (`context.addInitScript`). Self-contained: Playwright sends its source.
 */
export function reactProbe() {
  if (window.__pxsigProbe) return;
  const COMMITS = 500;
  const SPANS = 2000;
  const KEYS = 8;
  // Fibers visited in deleted subtrees per window before the probe stops counting unmounts.
  const LIMIT = 200000;
  const COMPONENT = new Set([0, 1, 11, 15]);
  const r2 = (/** @type {number} */ x) => Math.round(x * 100) / 100;
  /** @param {unknown} v an effect hook's state: a fresh object on every render, not a cause */
  const isEffect = (v) => !!v && typeof v === 'object' && 'create' in v && 'deps' in v;
  /** @type {ProbeState} */
  const p = {
    broken: false,
    noDeletions: false,
    unmountsOver: false,
    start: 0,
    phase: 'mount',
    count: 0,
    visited: 0,
    marks: { start: 0 },
    commits: [],
    totals: {},
    dropped: { commits: 0, spans: 0 },
    cum: { commits: 0, rendered: 0, mounted: 0, unmounted: 0, dur: null },
    reads: [],
    lastBefore: null,
    names: new Map(),
    spans: [],
    seen: new WeakSet(),
    cur: null,
    nameOf: () => 'Anonymous',
    begin(root, nameOf) {
      if (p.broken) return;
      try {
        p.nameOf = nameOf;
        const d = root.actualDuration;
        p.cur = {
          t: r2(performance.now() - p.start),
          dur: typeof d === 'number' ? r2(d) : null,
          phase: p.phase,
          rendered: 0,
          mounted: 0,
          unmounted: 0,
        };
      } catch {
        p.broken = true;
      }
    },
    fiber(f, name) {
      const c = p.cur;
      if (p.broken || !c) return;
      try {
        // React 18 and later list a parent's removed children in `deletions` (null when none);
        // React 17's fibers have no such field: its unmounts are unknown, never 0.
        if (!('deletions' in f)) p.noDeletions = true;
        else if (Array.isArray(f.deletions)) for (const d of f.deletions) unmounted(d, c);
        if (name == null) return;
        const alt = f.alternate;
        const n = stat(name);
        n.renders++;
        c.rendered++;
        if (!p.seen.has(f) && !(alt && p.seen.has(alt))) {
          n.instances++;
          p.seen.add(f);
          if (alt) p.seen.add(alt);
        }
        if (!alt) {
          n.mounts++;
          c.mounted++;
        } else why(f, alt, n);
        if (f.updateQueue?.memoCache) n.compiled = true;
        const self = typeof f.selfBaseDuration === 'number' ? f.selfBaseDuration : null;
        const total = typeof f.actualDuration === 'number' ? f.actualDuration : null;
        if (self != null && total != null) {
          n.timed = true;
          n.self += self;
          n.total += total;
        }
        if (p.spans.length >= SPANS) p.dropped.spans++;
        else
          p.spans.push({
            name,
            commit: p.count,
            start: typeof f.actualStartTime === 'number' ? r2(f.actualStartTime - p.start) : c.t,
            self: self == null ? null : r2(self),
            total: total == null ? null : r2(total),
          });
      } catch {
        p.broken = true;
      }
    },
    end() {
      const c = p.cur;
      p.cur = null;
      if (p.broken || !c) return;
      try {
        const s = (p.totals[c.phase] ??= {
          commits: 0,
          rendered: 0,
          mounted: 0,
          unmounted: 0,
          dur: null,
        });
        for (const t of [s, p.cum]) {
          t.commits++;
          t.rendered += c.rendered;
          t.mounted += c.mounted;
          t.unmounted += c.unmounted;
          if (c.dur != null) t.dur = r2((t.dur ?? 0) + c.dur);
        }
        if (c.phase !== 'after') p.lastBefore = c.t;
        if (p.commits.length < COMMITS) p.commits.push(c);
        else p.dropped.commits++;
        p.count++;
      } catch {
        p.broken = true;
      }
    },
    snap() {
      // Called by READ_RENDERS in the same task as its read: the row's counts are taken here.
      try {
        if (p.reads.length < 16) p.reads.push({ t: r2(performance.now() - p.start), ...p.cum });
      } catch {
        p.broken = true;
      }
    },
    reset() {
      p.broken = p.noDeletions = p.unmountsOver = false;
      p.start = performance.now();
      p.phase = 'mount';
      p.count = p.visited = 0;
      p.marks = { start: 0 };
      p.commits = [];
      p.totals = {};
      p.dropped = { commits: 0, spans: 0 };
      p.cum = { commits: 0, rendered: 0, mounted: 0, unmounted: 0, dur: null };
      p.reads = [];
      p.lastBefore = null;
      p.names = new Map();
      p.spans = [];
      p.seen = new WeakSet();
      p.cur = null;
    },
    mark(name) {
      p.marks[name] = r2(performance.now() - p.start);
      p.phase = name === 'interaction' ? 'interaction' : 'after';
    },
  };
  window.__pxsigProbe = p;
  /** @param {string} name */
  const stat = (name) => {
    let n = p.names.get(name);
    if (!n) {
      n = {
        instances: 0,
        mounts: 0,
        unmounts: 0,
        renders: 0,
        self: 0,
        total: 0,
        timed: false,
        why: { props: 0, state: 0, context: 0, hooks: 0, parent: 0 },
        keys: [],
        compiled: false,
      };
      p.names.set(name, n);
    }
    return n;
  };
  /**
   * The components in a deleted subtree (React lists them in the parent's `deletions` until the
   * next render of that parent), never the deleted fiber's siblings.
   * @param {HookFiber} top
   * @param {NonNullable<ProbeState['cur']>} c
   */
  const unmounted = (top, c) => {
    /** @type {(HookFiber | null)[]} */
    const stack = [top];
    while (stack.length) {
      const f = stack.pop();
      if (!f) continue;
      if (++p.visited > LIMIT) {
        // Only the unmounts are past counting: every other count stays exact.
        p.unmountsOver = true;
        return;
      }
      if (COMPONENT.has(f.tag)) {
        stat(p.nameOf(f)).unmounts++;
        c.unmounted++;
      }
      if (f !== top) stack.push(f.sibling);
      stack.push(f.child);
    }
  };
  /**
   * Why a component that had rendered before rendered again, against its last commit: changed prop
   * names, a state hook (or class state), another hook, a context value; else its parent.
   * @param {HookFiber} f
   * @param {HookFiber} alt
   * @param {ProbeName} n
   */
  const why = (f, alt, n) => {
    let any = false;
    const a = /** @type {Record<string, unknown> | null} */ (f.memoizedProps);
    const b = /** @type {Record<string, unknown> | null} */ (alt.memoizedProps);
    if (a !== b && a && b && typeof a === 'object' && typeof b === 'object') {
      /** @type {string[]} */
      const changed = [];
      for (const k of Object.keys(a)) if (!Object.is(a[k], b[k])) changed.push(k);
      for (const k of Object.keys(b)) if (!(k in a)) changed.push(k);
      if (changed.length) {
        n.why.props++;
        any = true;
        for (const k of changed) if (n.keys.length < KEYS && !n.keys.includes(k)) n.keys.push(k);
      }
    }
    if (f.tag === 1) {
      if (f.memoizedState !== alt.memoizedState) {
        n.why.state++;
        any = true;
      }
    } else {
      let state = false;
      let hooks = false;
      let h = /** @type {{ memoizedState?: unknown, queue?: unknown, next?: unknown } | null} */ (
        f.memoizedState
      );
      let o = /** @type {typeof h} */ (alt.memoizedState);
      for (let i = 0; h && o && typeof h === 'object' && i < 1000; i++) {
        if (!Object.is(h.memoizedState, o.memoizedState) && !isEffect(h.memoizedState)) {
          if (h.queue) state = true;
          else hooks = true;
        }
        h = /** @type {typeof h} */ (h.next);
        o = /** @type {typeof h} */ (o.next);
      }
      if (state) n.why.state++;
      if (hooks) n.why.hooks++;
      any = any || state || hooks;
    }
    /** @type {HookContextItem | null | undefined} */
    let x = f.dependencies?.firstContext;
    let y = alt.dependencies?.firstContext;
    for (let i = 0; x && y && i < 1000; i++) {
      if (!Object.is(x.memoizedValue, y.memoizedValue)) {
        n.why.context++;
        any = true;
        break;
      }
      x = x.next;
      y = y.next;
    }
    if (!any) n.why.parent++;
  };
}

/** In the page: mark the interaction's start or the capture (the commits after it are `after`). */
/** @param {string} name `interaction` or `capture` */
export const PROBE_MARK = (name) => {
  window.__pxsigProbe?.mark(/** @type {'interaction' | 'capture'} */ (name));
};

/**
 * In the page: what the probe recorded in this window. undefined: no probe or hook on the page;
 * null: no React renderer loaded.
 * @returns {ProbeRead | null | undefined}
 */
export const READ_PROBE = () => {
  const p = window.__pxsigProbe;
  const s = window.__pxsigRenders;
  if (!p || !s) return undefined;
  if (!s.injected) return null;
  return {
    build: s.build,
    react: s.react,
    broken: p.broken || s.broken,
    over: s.over,
    unmountsUnknown: p.noDeletions || p.unmountsOver,
    marks: p.marks,
    commits: p.commits,
    totals: p.totals,
    reads: p.reads,
    lastBefore: p.lastBefore,
    dropped: p.dropped,
    names: [...p.names],
    spans: p.spans,
  };
};

/**
 * Read the page's probe, never failing a render: undefined when the read itself failed.
 * @param {Page} page
 */
export const readProbe = (page) => page.evaluate(READ_PROBE).catch(() => undefined);

const r1 = (/** @type {number} */ x) => Math.round(x * 10) / 10;
/** @param {string} name */
const cut = (name) => (name.length > NAME_CHARS ? `${name.slice(0, NAME_CHARS - 1)}…` : name);

/**
 * The performance record from a read: the components past `KEEP` (by self time in development
 * builds, else by renders) folded, names cut at `NAME_CHARS`, then spans and commits halved, then
 * the last components folded, until it fits in `maxBytes`.
 * @param {ProbeRead} r
 * @param {{ settled: boolean, samples?: number, concurrency?: number, maxBytes?: number }} at
 * @returns {PerfRecord}
 */
export function perfRecord(r, { settled, samples = 0, concurrency = 1, maxBytes = MAX_BYTES }) {
  const timed = r.build === 'development';
  const by = timed
    ? (/** @type {[string, ProbeName]} */ [, a], /** @type {[string, ProbeName]} */ [, b]) =>
        b.self - a.self || b.renders - a.renders
    : (/** @type {[string, ProbeName]} */ [, a], /** @type {[string, ProbeName]} */ [, b]) =>
        b.renders - a.renders;
  const sorted = [...r.names].sort((x, y) => by(x, y) || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
  const kept = sorted.slice(0, KEEP);
  const rest = sorted.slice(KEEP);
  /** @type {Map<string, number>} */
  const index = new Map(kept.map(([name], i) => [name, i]));
  const unknown = r.unmountsUnknown;
  /** @type {PerfComponent[]} */
  const components = kept.map(([name, n]) => ({
    name: cut(name),
    ours: null,
    instances: n.instances,
    mounts: n.mounts,
    unmounts: unknown ? null : n.unmounts,
    renders: n.renders,
    self: n.timed ? r1(n.self) : null,
    total: n.timed ? r1(n.total) : null,
    why: { ...n.why },
    whyKeys: n.keys.map(cut),
    compiled: n.compiled,
  }));
  const spans = r.spans.flatMap((s) => {
    const c = index.get(s.name);
    return c === undefined
      ? []
      : [{ c, commit: s.commit, start: s.start, self: s.self, total: s.total }];
  });
  const marks = { ...r.marks };
  // Once React had settled: its last commit before the capture (the window's start with none),
  // kept in the page past the commit cap.
  if (settled) marks.settled = r.lastBefore ?? 0;
  /**
   * @template {{ unmounted: number }} T
   * @param {T} x
   * @returns {Unknowable<T>}
   */
  const blank = (x) => (unknown ? { ...x, unmounted: null } : x);
  /** @type {PerfRecord} */
  const rec = {
    v: 1,
    build: r.build,
    react: r.react,
    ...(r.broken ? { broken: /** @type {const} */ (true) } : {}),
    ...(r.over ? { over: /** @type {const} */ (true) } : {}),
    ...(unknown ? { unmountsUnknown: /** @type {const} */ (true) } : {}),
    ...(r.dropped.commits || r.dropped.spans ? { truncated: /** @type {const} */ (true) } : {}),
    window: marks,
    totals: Object.fromEntries(Object.entries(r.totals).map(([k, v]) => [k, blank(v)])),
    reads: r.reads.map(blank),
    commits: unknown ? r.commits.map(blank) : r.commits,
    components,
    ...(rest.length
      ? {
          folded: {
            components: rest.length,
            renders: rest.reduce((a, [, n]) => a + n.renders, 0),
            mounts: rest.reduce((a, [, n]) => a + n.mounts, 0),
            unmounts: unknown ? null : rest.reduce((a, [, n]) => a + n.unmounts, 0),
          },
        }
      : {}),
    spans,
    env: { build: r.build, react: r.react, samples, concurrency },
  };
  const size = () => Buffer.byteLength(JSON.stringify(rec));
  while (size() > maxBytes && (rec.spans.length || rec.commits.length)) {
    rec.truncated = true;
    if (rec.spans.length) rec.spans = rec.spans.slice(0, rec.spans.length >> 1);
    else rec.commits = rec.commits.slice(0, rec.commits.length >> 1);
  }
  // Still too large (long names, many prop names): the last components are folded, one by one.
  while (size() > maxBytes && rec.components.length) {
    const c = /** @type {PerfComponent} */ (rec.components.pop());
    const f = (rec.folded ??= {
      components: 0,
      renders: 0,
      mounts: 0,
      unmounts: unknown ? null : 0,
    });
    f.components++;
    f.renders += c.renders;
    f.mounts += c.mounts;
    if (f.unmounts != null && c.unmounts != null) f.unmounts += c.unmounts;
  }
  return rec;
}

/**
 * A check row's `perf` from the record: the counts before the capture, exact, and React's render
 * time per phase in development builds. null when no React renderer loaded.
 * @param {PerfRecord | null | undefined} rec
 * @param {boolean} interaction the entry has an interaction
 * @returns {PerfRow | null | undefined}
 */
export function rowPerf(rec, interaction) {
  if (rec === undefined) return undefined;
  if (rec === null) return null;
  const settled = rec.window.settled !== undefined;
  if (rec.broken) return { v: 1, counts: null, settled, broken: true };
  const zero = { t: 0, commits: 0, rendered: 0, mounted: 0, unmounted: 0, dur: null };
  // Taken at the same moments as `renders` (READ_RENDERS): the mount read, then the interaction's.
  const m = rec.reads[0] ?? zero;
  const at = rec.reads[1] ?? m;
  /** @param {number | null} a @param {number | null} b */
  const less = (a, b) => (a == null || b == null ? null : a - b);
  const walked = !rec.over;
  const i = {
    commits: at.commits - m.commits,
    rendered: at.rendered - m.rendered,
    unmounted: less(at.unmounted, m.unmounted),
    dur: less(at.dur, m.dur),
  };
  /** @type {PerfRow} */
  const row = {
    v: 1,
    counts: {
      mount: {
        commits: m.commits,
        rendered: walked ? m.rendered : null,
        mounted: walked ? m.mounted : null,
        excess: walked ? m.rendered - m.mounted : null,
      },
      ...(interaction
        ? { interaction: { commits: i.commits, rendered: walked ? i.rendered : null } }
        : {}),
      unmounted: rec.unmountsUnknown ? null : interaction ? at.unmounted : m.unmounted,
    },
    settled,
  };
  if (rec.build === 'development' && m.dur != null)
    row.ms = { mount: r1(m.dur), ...(interaction ? { interaction: r1(i.dur ?? 0) } : {}) };
  return row;
}

/**
 * The row fields from a render's counts: none when nothing was counted, or when the page had no
 * React and counting was only on by default (a project without React sees nothing new); with
 * counting asked for (`perf.probe` or `react.renders` true, or Measure renders), `null` says no
 * React renderer loaded, as before.
 * @param {import('../../types/react.js').RenderCounts | null | undefined} renders
 * @param {PerfRow | null | undefined} perf
 * @param {boolean} asked
 * @returns {{ renders?: import('../../types/react.js').RenderCounts | null, perf?: PerfRow | null }}
 */
export function measuredFields(renders, perf, asked) {
  if (renders === undefined || (renders === null && !asked)) return {};
  return { renders, ...(perf !== undefined ? { perf } : {}) };
}

/**
 * The performance record's file for a render: `<id>.perf.json` beside `<id>.png`.
 * @param {string} png
 */
export const perfFile = (png) => png.replace(/\.png$/i, '.perf.json');

/**
 * Write the render's record, any older one removed first (never an earlier render's), and return
 * the row's summary. `read` undefined: nothing was read (the probe is off, or the read failed).
 * @param {string} png
 * @param {ProbeRead | null | undefined} read
 * @param {{ settled: boolean, interaction: boolean, concurrency?: number }} at
 * @returns {PerfRow | null | undefined}
 */
export function writePerf(png, read, at) {
  const file = perfFile(png);
  rmSync(file, { force: true });
  if (!read) return read;
  const rec = perfRecord(read, at);
  writeFileSync(file, JSON.stringify(rec));
  return rowPerf(rec, at.interaction);
}
