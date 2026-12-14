/**
 * types/perf.d.ts — the React probe (`perf.probe`, lib/capture/react-probe.mjs): what it keeps in
 * the page, the performance record it writes beside each render (`<id>.perf.json`, docs/spec.md
 * "Performance record") and the compact summary a check row carries in `perf`.
 */
import type { HookFiber, RenderCounts } from './react.js';

/** The window a commit fell in: before the interaction, during it, or after the screenshot. */
export type ProbePhase = 'mount' | 'interaction' | 'after';

/** Why a component rendered, counted per render (one render can have several causes). */
export interface ProbeWhy {
  props: number;
  state: number;
  context: number;
  hooks: number;
  /** None of the above: its parent rendered it with shallowly equal props. */
  parent: number;
}

/** One commit. Times are ms since the window's start (a story switch, or the page load). */
export interface ProbeCommit {
  t: number;
  /** The root's `actualDuration`: development and profiling builds; null in production. */
  dur: number | null;
  phase: ProbePhase;
  rendered: number;
  mounted: number;
  unmounted: number;
}

/** A phase's totals, over every commit in it (never capped). */
export interface ProbeTotals {
  commits: number;
  rendered: number;
  mounted: number;
  unmounted: number;
  /** Σ of the commits' `dur`; null when React reported none. */
  dur: number | null;
}

/** The cumulative counts at a read of render counting (READ_RENDERS), ms since the window's start. */
export interface ProbeSnap extends ProbeTotals {
  t: number;
}

/** A count record whose `unmounted` is null when unmounts are unknown (React 17, or past the limit). */
export type Unknowable<T extends { unmounted: number }> = Omit<T, 'unmounted'> & {
  unmounted: number | null;
};

/** One component name, in the page. */
export interface ProbeName {
  instances: number;
  mounts: number;
  unmounts: number;
  renders: number;
  self: number;
  total: number;
  /** React reported durations for it (development builds). */
  timed: boolean;
  why: ProbeWhy;
  /** Changed prop names, at most 8; never values. */
  keys: string[];
  compiled: boolean;
}

/** One render of a component, for the timeline (in the page: by name). */
export interface ProbeSpanRaw {
  name: string;
  commit: number;
  start: number;
  self: number | null;
  total: number | null;
}

/** What `READ_PROBE` hands back from the page. */
export interface ProbeRead {
  build: 'development' | 'production';
  react: string | null;
  broken: boolean;
  /** Render counting's walk passed its limit. */
  over: boolean;
  /** No `deletions` on React's fibers (React 17), or the deleted subtrees passed their limit. */
  unmountsUnknown: boolean;
  marks: ProbeMarks;
  commits: ProbeCommit[];
  totals: Partial<Record<ProbePhase, ProbeTotals>>;
  reads: ProbeSnap[];
  /** The time of the last commit before the capture, past the commit cap too. */
  lastBefore: number | null;
  dropped: { commits: number; spans: number };
  names: [string, ProbeName][];
  spans: ProbeSpanRaw[];
}

/** The window's marks, ms since its start. */
export interface ProbeMarks {
  start: number;
  interaction?: number;
  capture?: number;
  /** React's last commit before the capture, when it had settled; absent when it had not. */
  settled?: number;
}

/** The probe's state in the page (`window.__pxsigProbe`); the hook calls it on every commit. */
export interface ProbeState {
  broken: boolean;
  noDeletions: boolean;
  unmountsOver: boolean;
  start: number;
  phase: ProbePhase;
  /** Commits since the window started, capped or not (a span's `commit`). */
  count: number;
  visited: number;
  marks: ProbeMarks;
  commits: ProbeCommit[];
  totals: Partial<Record<ProbePhase, ProbeTotals>>;
  dropped: { commits: number; spans: number };
  cum: ProbeTotals;
  reads: ProbeSnap[];
  lastBefore: number | null;
  names: Map<string, ProbeName>;
  spans: ProbeSpanRaw[];
  seen: WeakSet<object>;
  cur: ProbeCommit | null;
  nameOf: (f: HookFiber) => string;
  begin: (root: HookFiber, nameOf: (f: HookFiber) => string) => void;
  /** A fiber the hook's walk visited; `name` when it is a component that rendered in this commit. */
  fiber: (f: HookFiber, name: string | null) => void;
  end: () => void;
  /** Take the cumulative counts now (READ_RENDERS calls it). */
  snap: () => void;
  reset: () => void;
  mark: (name: 'interaction' | 'capture') => void;
}

/** A component in the record. */
export interface PerfComponent {
  name: string;
  /** One of the project's own components; null until pxsig knows (no inventory yet). */
  ours: boolean | null;
  instances: number;
  mounts: number;
  /** null when unmounts are unknown (`unmountsUnknown`). */
  unmounts: number | null;
  renders: number;
  /** ms, Σ selfBaseDuration and Σ actualDuration of its renders; null in production builds. */
  self: number | null;
  total: number | null;
  why: ProbeWhy;
  whyKeys: string[];
  compiled: boolean;
}

/** A span: one render of `components[c]` in commit `commit`. */
export interface PerfSpan {
  c: number;
  commit: number;
  start: number;
  self: number | null;
  total: number | null;
}

/** `<id>.perf.json` (docs/spec.md "Performance record"). */
export interface PerfRecord {
  v: 1;
  build: 'development' | 'production';
  react: string | null;
  /** The probe stopped on something it could not read; what it kept is partial. */
  broken?: true;
  /** The story was too large to walk: commits counted, components partial. */
  over?: true;
  /** Unmounts are unknown (React 17 has no `deletions`, or the deleted subtrees passed the limit). */
  unmountsUnknown?: true;
  /** Commits or spans were left out (the 500 and 2,000 caps, or the size limit). */
  truncated?: true;
  window: ProbeMarks;
  totals: Partial<Record<ProbePhase, Unknowable<ProbeTotals>>>;
  /** The cumulative counts at each read of render counting: the row's counts. */
  reads: Unknowable<ProbeSnap>[];
  commits: Unknowable<ProbeCommit>[];
  components: PerfComponent[];
  /** The components folded (past the 200 kept, or by the size limit), summed. */
  folded?: { components: number; renders: number; mounts: number; unmounts: number | null };
  spans: PerfSpan[];
  env: { build: PerfRecord['build']; react: string | null; samples: number; concurrency: number };
}

/** A check row's `perf`: the record's summary (docs/spec.md "Performance record"). */
export interface PerfRow {
  v: 1;
  counts: {
    mount: {
      commits: number;
      rendered: number | null;
      mounted: number | null;
      excess: number | null;
    };
    interaction?: { commits: number; rendered: number | null };
    unmounted: number | null;
  } | null;
  settled: RenderCounts['settled'];
  /** React's render time per phase, development builds only. */
  ms?: { mount: number; interaction?: number };
  broken?: true;
}

declare global {
  interface Window {
    /** The React probe of the story on this page (`perf.probe`, lib/capture/react-probe.mjs). */
    __pxsigProbe?: ProbeState;
  }
}
