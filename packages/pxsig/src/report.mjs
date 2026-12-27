#!/usr/bin/env node
/**
 * report.mjs — the dashboard's data, and the static report (`pxsig report`).
 *
 *   pxsig serve                                   # live, every project: http://127.0.0.1:6070
 *   pxsig report [--project x] [--out dir]        # static: one project, opens from disk
 *
 * `buildData(P)` gathers one project's output (<store>/reports/*.json, the run history, review
 * decisions); the server answers `/__pxsig/data?project=` with it. The dashboard itself ships
 * prebuilt in `dist/dashboard/` (see packages/dashboard).
 *
 * Producers: check.mjs and the server write check.json, review.json and history.ndjson; the
 * repository's research tools (scenarios, calibration, bench) write scenarios[-<suite>].json,
 * calibration[-<suite>].json, calibration-gate.json, calibration-detail.json and bench.json.
 * Every scenarios / calibration suite present is passed on, keyed by suite (`default` for the
 * unsuffixed file).
 *
 * `pxsig report` exits 2 on any error (no project, dashboard not built, unwritable output).
 */
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inlineData, pageDir } from './lib/dashboard-dir.mjs';
import { herePath } from './lib/machine.mjs';
import { shortPath } from './lib/paths.mjs';
import { readImage } from './lib/psig.mjs';
import { keptKey, readJson, tailLines } from './lib/files.mjs';
import { manifestSource } from './lib/source.mjs';
import { byStory } from './lib/approvals/story.mjs';
import { readCurrentReview } from './lib/kept-decisions.mjs';
import { readCurrentA11yReview } from './lib/kept-a11y.mjs';
import { PXSIG_VERSION, engineVersion, openProject } from './lib/workspace.mjs';
import { reactData } from './lib/react/data.mjs';
import { readRejections, withoutNotes } from './lib/rejections.mjs';
import { rejectionOptions } from './lib/rejections/packet.mjs';
import { rejectionPrompt } from './lib/rejections/prompt.mjs';
import { buildIdentity } from './lib/build-identity.mjs';
import { readManifest } from './lib/manifest-read.mjs';
import { withCauses } from './lib/mask-words.mjs';
/** @import { Manifest, Project } from './types.js' */
/** @import { CheckReport } from './types/t5.js' */
/** @import { ReactLive } from './types/react.js' */
/** @import { Rejection, RejectionKind, RejectionsFile } from './types/rejections.js' */

const here = dirname(fileURLToPath(import.meta.url));
/**
 * The dashboard (its classic build in classic/, BUILD.json or the build stamp at the top): the
 * prebuilt one, or PXSIG_DASHBOARD_DIR (a dashboard rebuilt on a project's own design system by
 * `pxsig dashboard build`).
 */
export const prebuiltDashboardDir = resolve(here, '..', 'dist', 'dashboard');
/**
 * The dashboard a static report is made from, and a server's unless it is given another
 * (`pxsig serve` picks one: lib/dashboard-dir.mjs; serve/create.mjs `dashboardDir`).
 */
export const dashboardDir = process.env.PXSIG_DASHBOARD_DIR
  ? resolve(process.env.PXSIG_DASHBOARD_DIR)
  : prebuiltDashboardDir;

/**
 * The folder of a dashboard's page, which serve serves and a static report is made from: the
 * build's classic script (`classic/`, one file that also runs from disk), else the folder as it is
 * (one made by hand). lib/dashboard-dir.mjs `pageDir`.
 * @param {string} [dir] the dashboard folder
 */
export const dashboardPageDir = (dir = dashboardDir) => pageDir(dir);

/** @typedef {{ at?: string, summary?: unknown, failedIds: string[] }} HistoryRun */

/**
 * One line of history.ndjson as `/data` lists it, or null for a line that does not parse.
 * @param {string} l
 * @returns {HistoryRun | null}
 */
function historyRun(l) {
  try {
    // A line the engine wrote (`--history`): `rows` maps an id to `[pass, …]`.
    const r = /** @type {{ at?: string, summary?: unknown, rows?: Record<string, unknown[]> }} */ (
      JSON.parse(l)
    );
    return {
      at: r.at,
      summary: r.summary,
      failedIds: Object.entries(r.rows ?? {})
        .filter(([, v]) => v[0] === 0)
        .map(([k]) => k),
    };
  } catch {
    return null;
  }
}

/**
 * The last lines read from each history.ndjson (null for one that does not parse), with the file's
 * size, inode and `keptKey` then. Each line holds every entry's result, so parsing 100 of them is
 * most of a `/data` answer: an unchanged file is not read again, and one that only grew in place
 * (the engine appends a line per check; a file replaced by rename is a new inode) has only its new
 * lines parsed.
 * @type {Map<string, { size: number, key: string | null, ino: bigint, limit: number, lines: (HistoryRun | null)[] }>}
 */
const historyKept = new Map();

/**
 * The lines appended to `p` since it was `size` bytes long (`size` > 0), or null when it was not
 * cut at a line end then.
 * @param {string} p
 * @param {number} size
 * @param {number} now the file's size now
 */
function linesSince(p, size, now) {
  const fd = openSync(p, 'r');
  try {
    const buf = Buffer.alloc(now - size + 1);
    readSync(fd, buf, 0, buf.length, size - 1);
    if (buf[0] !== 10) return null;
    const text = buf.toString('utf8', 1).trimEnd();
    return text ? text.split('\n') : [];
  } finally {
    closeSync(fd);
  }
}

/**
 * The last `limit` lines of the store's history.ndjson, as `/data` lists them.
 * @param {Project} P
 * @param {number} [limit]
 */
export function history(P, limit = 100) {
  const p = join(P.store.reports, 'history.ndjson');
  // bigint: an inode (an NTFS file id) can exceed 2^53, and times keep their nanoseconds.
  const st = statSync(p, { bigint: true, throwIfNoEntry: false });
  if (!st) return [];
  const size = Number(st.size);
  const key = keptKey(st);
  const kept = historyKept.get(p);
  const was = kept?.limit === limit && kept.ino === st.ino ? kept : undefined;
  let lines = key && was?.key === key ? was.lines : null;
  // Same inode and longer, its old end at a line end: read as an append, which is how the engine
  // writes the log (a line per check). A rewrite in place that grew it would read the same way.
  if (!lines && was && was.size > 0 && size > was.size) {
    const added = linesSince(p, was.size, size);
    if (added) lines = [...was.lines, ...added.map(historyRun)].slice(-limit);
  }
  // The log grows with every check; only its tail is read.
  lines ??= tailLines(p, limit).map(historyRun);
  historyKept.set(p, { size, key, ino: st.ino, limit, lines });
  return lines.filter((r) => r !== null);
}

/**
 * Every `<prefix>.json` / `<prefix>-<suite>.json` in the reports folder, keyed by suite.
 * @param {Project} P
 * @param {string} prefix
 * @param {string[]} [exclude]
 */
function suites(P, prefix, exclude = []) {
  /** @type {Record<string, unknown>} */
  const out = {};
  /** @type {string[]} */
  let names = [];
  try {
    names = readdirSync(P.store.reports);
  } catch {
    return out;
  }
  const re = new RegExp(`^${prefix}(?:-([a-z0-9][a-z0-9-]*))?\\.json$`, 'i');
  for (const n of names.sort()) {
    const m = n.match(re);
    if (!m || exclude.includes(m[1])) continue;
    const v = readJson(join(P.store.reports, n));
    if (v) out[m[1] ?? 'default'] = v;
  }
  return out;
}

/**
 * This pxsig's UI contract version, from the lock shipped with the dashboard source; null without it.
 * @returns {string | null}
 */
export function uiContractVersion() {
  for (const d of [join(here, '..', 'dashboard'), join(here, '..', '..', 'dashboard')])
    try {
      // contract-lock.json, generated by scripts/ui.mjs: `version` is a string.
      return /** @type {{ version: string }} */ (
        JSON.parse(readFileSync(join(d, 'src', 'ui', 'contract-lock.json'), 'utf8'))
      ).version;
    } catch {
      // not in this layout
    }
  return null;
}

/**
 * One project's dashboard data. `base` is the URL prefix of the project's files: `/p/<name>/`
 * when served, `./` for a static report; `live`, the server's React state (serve/react.mjs);
 * `dashboard`, the dashboard folder the page comes from.
 * @param {Project} P
 * @param {{ base?: string, live?: ReactLive | null, dashboard?: string }} [opts]
 */
export function buildData(
  P,
  { base = `/p/${encodeURIComponent(P.name)}/`, live = null, dashboard = dashboardDir } = {}
) {
  // The manifest pxsig wrote (docs/spec.md section 6).
  const manifest = /** @type {Manifest | null} */ (readManifest(P)) ?? {
    stories: [],
  };
  const read = (/** @type {string} */ name) => readJson(join(P.store.reports, `${name}.json`));
  // Every blocked row with its causes by code, so the dashboard never reads the engine's words.
  const check = withCauses(/** @type {CheckReport | null} */ (read('check')));
  // The React analysis: always when served, else only with results to show (lib/react/data.mjs).
  const react = reactData(P, { check, live });
  return {
    generatedAt: new Date().toISOString(),
    project: P.name,
    /** The project switcher's name for it: the project's `label`, else its name. */
    label: P.label ?? P.name,
    /** The scope the title names after "pxsig •": the workspace's label, else the project's. */
    scope: P.scope,
    /** What drew the page, for the top bar's tooltip and the Help section. */
    versions: {
      pxsig: PXSIG_VERSION,
      engine: engineVersion(P.rustBin),
      contract: uiContractVersion(),
    },
    /** Which build of the dashboard this is (lib/build-identity.mjs): no path. */
    build: buildIdentity(dashboard),
    store: relative(P.workspaceRoot, P.store.root),
    check,
    ...(react ? { react } : {}),
    gateCalibration: read('calibration-gate'),
    /** scenarios.json → `default`, scenarios-<suite>.json → `<suite>`. */
    scenarioSuites: suites(P, 'scenarios'),
    /** calibration[-<suite>].json, except the gate and detail calibrations (their own fields). */
    calibrationSuites: suites(P, 'calibration', ['gate', 'detail']),
    detailCalibration: read('calibration-detail'),
    bench: read('bench'),
    history: history(P),
    /** Less the decisions the store's check reports no longer bear out (lib/kept-decisions.mjs). */
    review: /** @type {Record<string, unknown>} */ (
      readCurrentReview(P.store.reports, { rows: check?.rows })
    ),
    /** Whether the inspector offers Approve story (`approvals.byStory`, off by default). */
    approvals: { byStory: byStory(P.config) },
    /** As `review` (lib/kept-a11y.mjs). */
    a11yReview: /** @type {Record<string, unknown>} */ (
      readCurrentA11yReview(P.store.reports, P.store.a11y, { rows: check?.rows })
    ),
    /** What the dashboard asks on Reject: the reason, unless `rejections.note.ask` is false. */
    settings: { rejections: { note: { ask: rejectionOptions(P.config).noteAsk } } },
    /**
     * The open rejections, with their reasons (lib/rejections.mjs) and each one's paragraph for an
     * assistant (Copy for an agent); a static report has none.
     */
    rejections: withPrompts(P, readRejections(P)),
    integrity: read('integrity'),
    storybook: { baseUrl: P.storybook.url },
    /** `dashboard-screens`: pxsig's own screens, with no Storybook to link to or re-check in. */
    source: manifestSource(P.manifestPath()),
    // renders/base/<id>.png is the baseline image inside each .psig, served (or written) by id.
    paths: {
      diffRoot: `${base}diffs/`,
      renders: `${base}renders/`,
      baselines: `${base}baselines/`,
      /** The rejection packets (`/p/<project>/reports/rejected/`, served to this origin only). */
      rejected: `${base}reports/rejected/`,
    },
    sigs: Object.fromEntries(
      (manifest.stories ?? []).map((s) => [s.id, `${base}sig/${encodeURIComponent(s.id)}`])
    ),
  };
}

/**
 * The open rejections, each with `prompt`: the words Copy for an agent copies, the same the
 * packet, the CLI and MCP use (lib/rejections/prompt.mjs).
 * @param {Project} P
 * @param {RejectionsFile} open
 * @returns {Record<RejectionKind, Record<string, Rejection & { prompt: string }>>}
 */
function withPrompts(P, open) {
  const store = relative(P.workspaceRoot, P.store.root);
  /** @param {RejectionKind} kind */
  const each = (kind) =>
    Object.fromEntries(
      Object.entries(open[kind]).map(([id, r]) => [
        id,
        {
          ...r,
          prompt: rejectionPrompt({
            id,
            project: P.name,
            kind,
            note: r.note,
            store,
            packet: r.packet,
          }),
        },
      ])
    );
  return { visual: each('visual'), a11y: each('a11y') };
}

/**
 * index.html with the data inlined (static) or with the placeholder left for the server.
 * @param {Omit<ReturnType<typeof buildData>, 'rejections'>} data
 * @param {string} [dashboard] the dashboard folder
 */
export function pageWithData(data, dashboard = dashboardDir) {
  return inlineData(readFileSync(join(dashboardPageDir(dashboard), 'index.html'), 'utf8'), {
    ...data,
    static: true,
  });
}

/**
 * Write a static report for one project into `out`: the app, the data and the images it shows.
 * @param {Project} P
 * @param {string} out
 * @param {string} [dashboard] the dashboard folder
 */
export function writeStaticReport(P, out, dashboard = dashboardDir) {
  const dir = dashboardPageDir(dashboard);
  if (!existsSync(join(dir, 'index.html')))
    throw new Error(`the dashboard is not built (${shortPath(P.workspaceRoot, dashboard)})`);
  mkdirSync(join(out, 'assets'), { recursive: true });
  for (const f of readdirSync(join(dir, 'assets')))
    copyFileSync(join(dir, 'assets', f), join(out, 'assets', f));
  // A static report is made to be shared: the reasons belong to the live session.
  const { rejections: _open, ...shared } = buildData(P, { base: './', dashboard });
  const data = {
    ...shared,
    // review.json and a11y-review.json are pxsig's own files: entry id → decision.
    review: withoutNotes(/** @type {Record<string, { note?: string }>} */ (shared.review)),
    a11yReview: withoutNotes(/** @type {Record<string, { note?: string }>} */ (shared.a11yReview)),
  };
  writeFileSync(join(out, 'index.html'), pageWithData(data, dashboard));
  // Images: latest renders and diffs as they are; baseline images out of their .psig files.
  const copyDir = (/** @type {string} */ from, /** @type {string} */ to) => {
    if (!existsSync(from)) return;
    mkdirSync(to, { recursive: true });
    for (const f of readdirSync(from))
      if (/\.(png|html)$/.test(f)) copyFileSync(join(from, f), join(to, f));
  };
  copyDir(P.store.latest, join(out, 'renders', 'latest'));
  copyDir(P.store.diffLatest, join(out, 'diffs', 'latest'));
  mkdirSync(join(out, 'renders', 'base'), { recursive: true });
  // The manifest pxsig wrote (docs/spec.md section 6).
  const manifest = /** @type {Manifest | null} */ (readManifest(P)) ?? {
    stories: [],
  };
  let images = 0;
  for (const e of manifest.stories) {
    const img = readImage(resolve(P.workspaceRoot, e.sig));
    if (img) {
      writeFileSync(join(out, 'renders', 'base', `${e.id}.png`), img);
      images++;
    }
  }
  return { data, images };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { parseArgs, strFlag } = await import('./lib/args.mjs');
  const { flags } = parseArgs(process.argv.slice(2));
  try {
    const P = openProject({
      project: strFlag(flags, 'project'),
      workspace: strFlag(flags, 'workspace'),
    });
    const out = resolve(strFlag(flags, 'out') ?? join(P.store.reports, 'site'));
    const { images } = writeStaticReport(P, out);
    // Relative to the current folder: it opens from there, and an absolute path names the user.
    console.log(
      `[report] ${herePath(join(out, 'index.html'))} · project ${P.name} · ${images} baseline images`
    );
  } catch (e) {
    // openProject and the writes above throw an Error.
    console.error(`[report] ${/** @type {Error} */ (e).message}`);
    process.exit(2);
  }
}
