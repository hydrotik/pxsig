/** The report data's shape (data.ts re-exports every type), from the server or a static report. */
import type { ReactData, RenderCounts } from './react-types';
import type { TextDiff } from './text-types';

export interface Metrics {
  ssim: number;
  changedCells: number;
  changedCellsPct: number;
  maxCellDiff: number;
  colorDiffPct: number;
  edgeDiffPct: number;
  psnr: number | 'inf';
  ahashHamming: number;
  dhashHamming: number;
  identical: boolean;
  grid: number;
  threshold: number;
}
export interface DetailResult {
  changedTiles: number;
  newEdgeTiles: number;
  maxBlockDelta: number;
  tripped: number[];
}
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
  px: number;
}
export interface A11yViolation {
  id: string;
  impact: string | null;
  help: string;
  nodes: number;
  targets: string[];
}
/** A mask that applied to a render (docs/spec.md "Masks"): its share of the capture, 0..1. */
export interface MaskRecord {
  selector: string;
  source: 'attribute' | 'story' | 'project' | 'workspace';
  /** The `data-volatile` attribute's value, when it has one. */
  reason?: string;
  area: number;
}
export interface Row {
  id: string;
  story: string;
  mode: string;
  state: string | null;
  /** The entry's Storybook globals (`theme:light;colorway:default`), from the manifest entry. */
  globals?: string;
  browser?: string;
  pass: boolean;
  changed?: boolean;
  /** No signature yet: rendered, waiting for a person to approve its first render. */
  new?: boolean;
  /** Synthesised from the integrity ledger: a NEW entry with no render or verdict yet. */
  pending?: boolean;
  flaky?: boolean;
  skipped?: boolean;
  inherited?: boolean;
  cached?: boolean;
  error?: string | null;
  renderMs?: number;
  metrics: Metrics | null;
  reasons?: string[];
  detail?: DetailResult | null;
  gate?: Record<string, unknown>;
  pixels?: {
    width: number;
    height: number;
    changed: number;
    maxDelta: number;
    regions: Region[];
    regionCount: number;
  } | null;
  a11y?: {
    violations?: A11yViolation[];
    new?: number;
    baseline?: string[] | null;
    error?: string;
  } | null;
  retry?: { attempt: number; metrics: Metrics };
  /** React render counts (`react.renders`, or Measure renders); null: no React on the page. */
  renders?: RenderCounts | null;
  /**
   * What the story's page said while it rendered (docs/spec.md, "Runtime signals"): errors fail
   * the check unless the runtime gate is on warn or off; warnings are alerts. Absent when the page said nothing.
   */
  runtime?: {
    errors: { source: 'exception' | 'rejection' | 'console'; message: string }[];
    warnings: { source: 'exception' | 'rejection' | 'console' | 'react'; message: string }[];
    more?: { errors: number; warnings: number };
    longTasks?: { count: number; longestMs: number };
    /** The page's messages could not be read: one warning. */
    unread?: true;
  };
  /** Text labels (text capture on, docs/spec.md "Text labels"): beside the verdict, never changing it. */
  textDiff?: TextDiff;
  /** The render's masks, when any. */
  masks?: MaskRecord[];
  /** The share of the capture all of the render's masks cover together (over 25%: a warning). */
  masksCoverage?: number;
  /** Each mask over 25% of the capture on its own (the Masks section marks it Over 25%). */
  masksLarge?: Omit<MaskRecord, 'reason'>[];
  /** The masks differ from the baseline's (the row fails as "masks changed"): selectors. */
  masksChanged?: {
    added: string[];
    removed: string[];
    grew: string[];
    moved?: string[];
    count?: string[];
  };
  /** Masks no approval passes (over 50% of the capture together, or on the story root). */
  masksBlocked?: {
    coverage?: number;
    root?: string[];
    problems?: { kind: 'container' | 'reason' | 'unmeasured' | 'overflow'; element: string }[];
    /** Each cause by its code (a problem's kind, `coverage` or `root`), with its reason. */
    causes?: { code: string; reason: string }[];
  };
  /** The baseline's masks, set with `masksChanged`. */
  masksBaseline?: MaskRecord[];
  /** On a passing row: whether any pixel of the render is not the baseline image's (0.7.7 and later). */
  differs?: boolean | null;
}
export interface CheckReport {
  generatedAt: string;
  /**
   * Absent from a check.json a server created before 0.7.8, or while the project's manifest did not
   * load.
   */
  manifest?: {
    grid: number;
    /**
     * The project's gate (built-in defaults merged in); a story can override it. Absent when no CLI
     * check, and no server check of every entry, has written this check.json.
     */
    gate?: Record<string, unknown> | null;
    /**
     * `false` when the project writes no detail channel into new baselines (0.7.8 and later; absent
     * before). Baselines that already carry one are still checked.
     */
    detail?: boolean;
    modes: Record<
      string,
      { globals: string; colorScheme: string; viewport?: number[]; browser?: string }
    > | null;
    defaultMode: string;
  };
  summary: {
    entries: number;
    checked: number;
    skipped: number;
    passed: number;
    failed: number;
    flaky: number;
    errors: number;
    cached: number;
    a11yViolations: number;
    a11yNew: number;
    modes: string[];
    concurrency: number;
    renderWallMs: number;
    rustEngineMs: number;
    rustProcessMs: number;
    retryMs: number;
    affected: string | null;
    totalMs: number;
    /** The runtime gate the check ran with (`enforce`, `warn`, `off`); present when a row has `runtime`. */
    runtimeGate?: string;
  };
  rows: Row[];
}
export interface ScenarioRow {
  id: string;
  error?: string | null;
  changed: boolean;
  pass: boolean | null;
  wholeImagePass: boolean | null;
  metrics: Metrics | null;
  detail: DetailResult | null;
  reasons: string[];
  renderMs?: number;
}
export interface Scenario {
  name: string;
  kind: 'regression' | 'noise';
  title: string;
  change: string;
  summary: {
    /** Renders that checked without error. */
    stories: number;
    /** Renders that errored (no verdict). */
    errors: number;
    changed: number;
    /** Renders the shipped gate failed, changed or not. */
    failed: number;
    detected: number;
    detectedWholeImage: number;
    falsePositives: number | null;
    renderWallMs: number;
    rustEngineMs: number;
  };
  rows: ScenarioRow[];
}
export interface ScenarioReport {
  generatedAt: string;
  project?: string;
  gate: Record<string, unknown>;
  suite: { name: string; title: string; pattern?: string } | null;
  sample: { every: number; stories: number; concurrency?: number };
  renders?: string;
  scenarios: Scenario[];
}
/** One candidate whole-image rule at one grid (tools/calibrate.mjs). */
export interface CalibrationRule {
  name: string;
  label: string;
  threshold: number;
  falsePositives: number;
  caught: number;
  changed: number;
  recall: number;
  per: Record<string, { caught?: number; falsePositives?: number; of: number }>;
}
export interface CalibrationReport {
  generatedAt: string;
  project?: string;
  suite: { name: string; title: string; pattern?: string } | null;
  minCellPx: number | null;
  renders: number;
  grids: {
    grid: number;
    signatureBytes: number;
    msPerCompare: number;
    rules: CalibrationRule[];
    best: string | null;
  }[];
}
/** One detail-gate rule at one detail build (tools/calibrate-detail.mjs, without its `per`). */
export interface DetailCandidate {
  build: { tile: number; block: number; selEnergy: number };
  k: number;
  T: number;
  /** null: no rise limit (Infinity in the sweep). */
  E: number | null;
  fp: number;
  caught: number;
  changed: number;
  detailOnly: number;
  avgRecordBytes: number;
}
/** calibration-detail.json (tools/calibrate-detail.mjs): the fields the dashboard reads. */
export interface DetailCalibrationReport {
  generatedAt: string;
  project?: string;
  renders: number;
  sweepMs: number;
  sigOnly: { caught: number; changed: number; fp: number };
  best: DetailCandidate | null;
  topAdmissible: DetailCandidate[];
}
/** tools/bench.mjs. Every section is optional: a partial or older run may lack any of them. */
export interface BenchReport {
  generatedAt: string;
  project?: string;
  stories: number;
  cpus: number;
  cpu: string | null;
  runs: number;
  /** Batch check by thread count (median of `runs`). */
  check?: { rust?: Record<string, { internalMs: number; wallMs: number }> };
  capture?: { rustWallMs: number; rustInternalMs: number };
  /** One compare: a CLI process per call vs a request to the stdio daemon. */
  perCall?: { rustMs: number; serveMs: number; samples: number };
  memory?: { rustPeakRssBytes: number | null };
  footprint?: { rustBinaryBytes: number };
  render?: {
    stories: number;
    byConcurrency: Record<
      string,
      { wallMs: number; msPerStory: number; errors: number; reloads?: number }
    >;
  };
}
export interface HistoryRun {
  at: string;
  summary: { stories: number; failed: number; cached: number; elapsedMs: number };
  failedIds: string[];
}
export interface ReviewEntry {
  /** `reviewed`: a passing baseline marked reviewed as it is (the entry's status stays its verdict's). */
  state: 'approved' | 'rejected' | 'reviewed';
  at: string;
  sha256?: string;
  /** A reject's reason: one line, at most 280 characters. */
  note?: string;
  /** False: the reason was not kept (reports/ not git-ignored, or git could not say). */
  noteKept?: false;
}
/** An accessibility decision (a11y-review.json). */
export interface A11yDecision {
  state: 'accepted' | 'rejected';
  at: string;
  note?: string;
  noteKept?: false;
}
/**
 * An open rejection (the server's reports/rejections.json): kept past the entry's next check until
 * it passes, is approved, undone or dismissed.
 */
export interface Rejection {
  at: string;
  via: string;
  /** The leading reason; null: none given. */
  note: string | null;
  notes: { at: string; via: string; note: string | null }[];
  checks: { at: string; pass: boolean; ssim?: number | null; new?: number }[];
  /** The rejection packet's folder, store-relative (`reports/rejected/<id>/`); null: none yet. */
  packet: string | null;
  /** Why no packet was written. */
  packetError?: string;
  /** One paragraph for an assistant: what Copy for an agent copies. */
  prompt?: string;
}
/** One issue on an entry (lib/integrity.mjs; codes and severities in INTEGRITY.md). */
export interface IntegrityIssue {
  code: string;
  severity: 'error' | 'warn' | 'info';
  reason: string;
}
export interface IntegrityEntry {
  id: string;
  story: string;
  component: string;
  mode: string | null;
  state: string | null;
  status: string;
  severity: 'error' | 'warn' | 'info';
  issues: IntegrityIssue[];
  files: { sig: string; sigExists: boolean; baseImage: boolean; latestRender: boolean } | null;
  /** No person approved its baseline: its place in the review queue, or written since it closed. */
  unreviewed?: { queue?: number; new?: boolean; by: string; sha256?: string };
}
export interface IntegrityComponent {
  component: string;
  status: string;
  severity: 'error' | 'warn' | 'info';
  entries: number;
  stories: number;
  counts: Record<string, number>;
  /** How many of its baselines no person approved; absent when none. */
  unreviewed?: number;
}
export interface IntegrityLedger {
  schemaVersion: number;
  generatedAt: string;
  sources: {
    storyIndex: {
      source: 'storybook' | 'static' | 'dashboard-screens';
      reachable?: boolean;
      healthy?: boolean;
      error?: string;
      inScope: number;
    };
    report: { generatedAt?: string; rows?: number; missing?: boolean };
  };
  setup: { code: string; severity: string; reason: string; count?: number }[];
  summary: {
    status: 'clean' | 'warnings' | 'attention';
    headline: string;
    entries: number;
    components: number;
    componentsBySeverity: Record<'error' | 'warn' | 'info', number>;
    bySeverity: Record<'error' | 'warn' | 'info', number>;
    byCode: Record<string, number>;
    /** Baselines no person approved: the queue, the growth past it. */
    unreviewed: {
      count: number;
      queue: number;
      new: number;
      order: 'file' | 'name';
      next: string[];
    };
  };
  components: IntegrityComponent[];
  entries: IntegrityEntry[];
}

/** The server's summary of the dashboard's repair plan (lib/repair/summary.mjs). */
export interface RepairSummary {
  entries: number;
  steps: { action: string; count: number }[];
}

export interface Data {
  generatedAt: string;
  /** The project this data belongs to (one server can serve several). */
  project?: string;
  /** The project switcher's name for it: the project's `label`, else its name. */
  label: string;
  /**
   * The application under review, after "pxsig •" in the title: the workspace's `label`, else the
   * project's `label`, else its name.
   */
  scope: string;
  /** What drew the page: pxsig, its engine and the UI contract (null when unknown). */
  versions: { pxsig: string | null; engine: string | null; contract: string | null };
  /**
   * Which build of the dashboard this page is (the server's lib/build-identity.mjs): the pxsig
   * version it was built for, pxsig's commit, whether that checkout had uncommitted changes and
   * their fingerprint (null for a release build), the design system's commit, the adapter's name and when it was
   * built. Null or absent when the build records none.
   */
  build?: BuildIdentity | null;
  /** The project's store, relative to the workspace root (for copyable paths). */
  store?: string;
  check: CheckReport | null;
  /** scenarios.json → `default`, scenarios-<suite>.json → `<suite>`. */
  scenarioSuites?: Record<string, ScenarioReport>;
  /** calibration[-<suite>].json, keyed the same way (the gate and detail calibrations excluded). */
  calibrationSuites?: Record<string, CalibrationReport>;
  /** calibration-gate.json (tools/calibrate-gate.mjs); the dashboard does not read it. */
  gateCalibration?: unknown;
  /** null when the report has no calibration-detail.json. */
  detailCalibration: DetailCalibrationReport | null;
  bench: BenchReport | null;
  history: HistoryRun[];
  review: Record<string, ReviewEntry>;
  /** The project's approval settings; `byStory` offers Approve story (off, or absent: one entry, one decision). */
  approvals?: { byStory?: boolean };
  /** Decisions on entries' accessibility violations (a11y-review.json); separate from the visual review. */
  a11yReview?: Record<string, A11yDecision>;
  /** The open rejections by kind, then entry id (served only; never in a static report). */
  rejections?: { visual: Record<string, Rejection>; a11y: Record<string, Rejection> };
  /** `rejections.note.ask` (pxsig.config.json): false, Reject decides at once with no reason. */
  settings?: { rejections?: { note?: { ask?: boolean } } };
  storybook: { baseUrl: string };
  /** `dashboard-screens`: pxsig's own screens (no Storybook to open, nothing to re-check here). */
  source?: 'storybook' | 'dashboard-screens';
  /** `rejected`: the rejection packets' folder. */
  paths: { diffRoot: string; renders: string; baselines: string; rejected: string };
  sigs: Record<string, string>;
  integrity?: IntegrityLedger | null;
  /** The safe repair the dashboard would run (served only): its runnable steps, entries counted once. */
  repair?: RepairSummary | null;
  /** Whether this server holds the store's lock (served only): without it, writes are refused. */
  storeHeld?: boolean;
  /** The React analysis (always when served; in a static report only with results to show). */
  react?: ReactData;
  /** Set when the data was inlined into a static report. */
  static?: boolean;
}

declare global {
  interface Window {
    PXSIG?: Data;
  }
}

/** A dashboard build's identity, as `data.build` carries it. */
export interface BuildIdentity {
  pxsig: string | null;
  commit: string | null;
  dirty: boolean | null;
  /** The fingerprint (sha256) of those uncommitted changes; null when clean or not recorded. */
  changes?: string | null;
  designSystem: { commit: string; dirty: boolean } | null;
  adapter: string | null;
  builtAt: string | null;
}
