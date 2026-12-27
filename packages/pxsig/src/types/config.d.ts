/**
 * types/config.d.ts — the command line, the workspace and the project config (lib/args.mjs,
 * lib/workspace.mjs; schema/project.json is the source). Types only; types.d.ts re-exports them.
 */
// --- args (lib/args.mjs) -------------------------------------------------------------------------

/** Parsed command-line flags: `--name value` → string, a bare `--name` → true. */
export type Flags = Record<string, string | boolean | undefined>;

// --- workspace (lib/workspace.mjs) ---------------------------------------------------------------

/** A project as the workspace file lists it, before its config is read. */
export interface ProjectRef {
  name: string;
  /** Absolute folder. */
  dir: string;
  /** Absolute path of its `pxsig.config.json`. */
  configPath: string;
}

/** `pxsig.workspace.json` (schema/workspace.json). Read as written: only `projects` is checked. */
export interface WorkspaceFile {
  $schema?: string;
  version?: number;
  /** Project name → its folder, relative to the workspace root. */
  projects?: Record<string, string>;
  /** Project config keys applied under each project's own config. */
  defaults?: Record<string, unknown>;
  /** The pxsig versions this workspace needs, as a range. */
  requires?: string;
  /** The application the workspace is: the dashboard title after "pxsig •". */
  label?: unknown;
  server?: { port?: number };
}

/**
 * A project's `pxsig.config.json` (schema/project.json), as read: any subset of the config keys.
 * `loadProject` merges it over the defaults.
 */
export type ConfigFile = Record<string, unknown> & { name?: string; modes?: Record<string, Mode> };

/** The keys of a `package.json` pxsig reads. */
export interface PackageJson {
  name?: string;
  version?: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

/** What `findWorkspace` returns. */
export interface Workspace {
  /** Absolute folder holding `pxsig.workspace.json`, or the single package's folder. */
  root: string;
  /** `workspaceId(root)` (lib/workspace/peers.mjs): what the server's status answer names it by. */
  id: string;
  /** Absolute path of `pxsig.workspace.json`; null for a single package without one. */
  file: string | null;
  /** `label` from the workspace file (1 to 60 characters); null without one. */
  label: string | null;
  /** `defaults` from the workspace file: the project config layer below each project's own. */
  defaults: Record<string, unknown>;
  /** `server` from the workspace file (`port`). */
  server: { port?: number };
  projects: ProjectRef[];
}

// --- config (lib/workspace.mjs; schema/project.json is the source) -------------------------------

/** `[width, height]` in CSS pixels. */
export type Size = [number, number];

/**
 * A named render setting (schema `$defs/mode`). A type, not an interface, so it is a plain object
 * to `isObj` (lib/workspace.mjs).
 */
export type Mode = {
  globals?: string;
  colorScheme?: 'light' | 'dark';
  viewport?: Size;
  browser?: 'chromium' | 'firefox' | 'webkit';
  extends?: string;
};

/** The gate's detail rule: off, on with the defaults, or tuned. */
export type DetailGate = boolean | { blockDelta?: number; energyDelta?: number; minTiles?: number };

/** The gate's color rule: off, on with the defaults, or tuned (schema `$defs/colorGate`). */
export type ColorGate =
  | boolean
  | { deltaE?: number; minArea?: number; cellDeltaE?: number; minCells?: number };

export interface Gate {
  threshold: number;
  minCells: number;
  minSsim: number;
  maxChangedPct: number;
  maxEdgePct?: number;
  detail: DetailGate;
  color: ColorGate;
}

export type GateMode = 'enforce' | 'warn';

/**
 * The merged config of a project: built-in defaults, then each layer on top (lib/workspace.mjs).
 * A type, not an interface, so the merged layers (`Record<string, unknown>`) can be cast to it.
 */
export type Config = {
  $schema?: string;
  version?: number;
  name?: string;
  label?: string | null;
  srcRoot: string;
  storybook: { url: string; configDir: string | null; staticDir: string | null };
  store: { dir: string; layout: 'package' | 'colocated' };
  capture: {
    viewport: Size;
    settleMs: number;
    target: string;
    waitFor: { selector: string; minMs?: number; stableMarkup?: string }[];
    browserEndpoint: string | null;
    /** The platform `pxsig browser start` runs the image as (`docker run --platform`); null: Docker's. */
    browserPlatform: 'linux/amd64' | 'linux/arm64' | null;
    /** Chromium arguments passed after pxsig's own (`CHROMIUM_ARGS`). */
    launchArgs: string[];
    /** Selectors masked in every story; replaces the inherited list. */
    ignore?: string[];
    /** Selectors added to the inherited list. */
    addIgnore?: string[];
    /** The widths a width suite captures every story at, in configured order (lib/responsive.mjs). */
    widths?: number[];
  };
  grid: number;
  minCellPx: number;
  detail: boolean;
  trim: false | { pad?: number; tolerance?: number };
  gate: Gate;
  modes: Record<string, Mode>;
  defaultMode: string | null;
  modesByDefault: string[] | null;
  /** `widths` marks a width suite: true for capture.widths, or its own list (lib/responsive.mjs). */
  suites: Record<
    string,
    { modes?: string[] | 'all'; addModes?: string[] | 'all'; widths?: true | number[] }
  >;
  /** The width suite's review settings (lib/responsive.mjs). */
  responsive?: { defaultWidth?: number | null; reviewEveryWidth?: boolean };
  affects: {
    workspaceDeps: boolean;
    extra: string[];
    ignore: string[];
    aliases: Record<string, string>;
    unresolved: string[];
  };
  env?: { ignore?: string[]; fontProbe?: string[]; strict?: boolean };
  enforcement?: {
    default?: GateMode;
    gates?: Partial<Record<'visual' | 'verify' | 'env' | 'doctor' | 'stale', GateMode>> & {
      a11y?: GateMode | 'off';
      runtime?: GateMode | 'off';
    };
    warnUntil?: string;
    noticeDays?: number;
    advisoryExit?: number;
  };
  nonVisual: string[];
  a11y: boolean;
  /** React analysis (lib/react/config.mjs reads and checks it; a bad value never fails a run). */
  react?: unknown;
  /** Text capture (lib/text/config.mjs reads and checks it; a bad value never fails a run). */
  text?: unknown;
  integrity: {
    requireBaselineImages?: boolean;
    staleAfterSourceChange?: boolean;
    sourceRoots?: string[] | null;
    maxTracedFiles?: number;
    severity?: Record<string, 'error' | 'warn' | 'info'>;
    indexTimeoutMs?: number;
    renderSkewMs?: number;
    manifests?: string[];
  };
  importPathPattern?: string;
  approvals?: {
    /** No longer read (0.7.6): no log names a person. Still loads; doctor reports it. */
    identity?: 'none' | 'git-email';
    level?: 'standard' | 'strict';
    /** The dashboard's Approve story (one batch for a story's waiting entries); off by default. */
    byStory?: boolean;
    /** A workspace-relative JSON file ordering the review queue (lib/integrity/unreviewed.mjs). */
    reviewOrder?: string;
  };
  dashboard?: { ui?: string };
  /** The drift alarm (lib/drift.mjs): `drift-high` when both are reached. */
  drift?: { warnAt?: { count?: number; share?: number } };
  /** Rejection notes and packets (lib/rejections/packet.mjs `rejectionOptions`). */
  rejections?: {
    note?: { ask?: boolean };
    packet?: boolean;
    crop?: { pad?: number; max?: number; scale?: 'auto' | 1 | 2 | 4; annotate?: boolean };
    structure?: string;
  };
};

/** Absolute paths of a project's store (`<project>/.pxsig/` by default). */
export interface Store {
  root: string;
  layout: 'package' | 'colocated';
  baselines: string;
  latest: string;
  retry: string;
  diffs: string;
  diffLatest: string;
  reports: string;
  cache: string;
  history: string;
  trash: string;
  approvals: string;
  a11y: string;
  /** The check report: `reports/check.json`, or `reports/check-<suite>.json` for a suite. */
  check: (suite?: string | null) => string;
  /** The server's visual decisions: `reports/review.json`. */
  review: string;
  /** The React render report: `reports/react.json`. */
  react: string;
  /** The integrity ledger: `reports/integrity.json`. */
  ledger: string;
}

/** A project, resolved: what `loadProject` / `openProject` return. */
export interface Project {
  name: string;
  /** The project switcher's name for it (config `label`); null: the name. */
  label: string | null;
  /**
   * The scope the dashboard title names after "pxsig •": the workspace's `label`, else the
   * project's `label`, else its name.
   */
  scope: string;
  /** Absolute project folder. */
  root: string;
  workspaceRoot: string;
  workspaceFile: string | null;
  configPath: string;
  config: Config;
  /** Which layer set each config key (dotted path → layer name). */
  configSources: Record<string, string>;
  /** The masks `capture.ignore` / `capture.addIgnore` set, each with its layer (lib/capture/masks.mjs). */
  masks: { selector: string; source: 'attribute' | 'story' | 'project' | 'workspace' }[];
  srcRoot: string;
  storybook: { url: string; configDir: string | null; staticDir: string | null };
  modes: Record<string, Mode>;
  defaultMode: string;
  modesByDefault: string[];
  /** Workspace-relative paths whose change affects every entry. */
  affects: string[];
  affectsIgnore: string[];
  affectsAliases: Record<string, string>;
  affectsUnresolved: string[];
  store: Store;
  manifestPath: (suite?: string | null) => string;
  sigFor: (id: string, importPath: string | null | undefined) => string;
  rustBin: string;
  serverUrl: () => string;
}

/** A problem the integrity ledger's `setup` lists (workspace, engine, image). */
export interface SetupProblem {
  code: string;
  severity: 'error' | 'warn' | 'info';
  reason: string;
}

/** Where a peer dependency is looked for (`resolvePeer`): a project, or any folders. */
export type PeerBase = { root?: string; workspaceRoot?: string } | null | undefined;

/** What launches Chromium (`launchBrowser`): a peer base, and the project's `capture.launchArgs`. */
export type LaunchBase =
  | (NonNullable<PeerBase> & { config?: { capture?: { launchArgs?: string[] } } })
  | null
  | undefined;

/** `ghcr.io/hydrotik/pxsig:<pxsig>-pw<playwright>…`, read by `parseImageTag`. */
export interface ImageTag {
  pxsig: string;
  playwright: string;
}

// --- args (lib/args.mjs) -------------------------------------------------------------------------

/** A flag no command knows, as `unknownFlags` reports it. */
export interface UnknownFlag {
  name: string;
  /** The closest known flag, within two edits (one for a short name). */
  suggestion: string | null;
  /** The word it took as its value, if any. */
  took: string | null;
}

/** One command (or subcommand, or the global options) in help/commands.json: only what args.mjs reads. */
export interface HelpCommand {
  flags?: { name: string; value?: string }[];
  subcommands?: Record<string, HelpCommand>;
}

/** help/commands.json, as far as args.mjs reads it. */
export interface HelpCommands {
  global: HelpCommand;
  commands: Record<string, HelpCommand>;
}
