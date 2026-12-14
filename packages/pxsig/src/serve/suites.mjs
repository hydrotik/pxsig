/**
 * serve/suites.mjs — a project's suites in the server (docs/server.md, "Suites"). A suite is one
 * the config names (`suites.<name>`, the built-in `responsive` when the project has widths) or a
 * `manifest.<name>.json` in the store. Each gets a state over its project's (`suiteOf`): its own
 * manifest, run manifest, report (`reports/check-<name>.json`) and check queue; every other field
 * (the store lock, review.json and its decisions' chain, the running check, integrity) is the
 * project's, read and written through. So one check runs at a time per project, whichever manifest
 * it checks, and every guard a decision passes is the project's. Entry ids are unique across a
 * project's manifests (a width id carries `@<mode>-<width>`), so a decision names its entry by id
 * alone and `forRequest` finds the suite. A name is used in a path only once it is one of
 * `suiteNames`.
 */
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readJson } from '../lib/files.mjs';
import { suiteWidths } from '../lib/responsive.mjs';
import { writeRunManifest } from '../lib/workspace.mjs';
import { httpError } from './http.mjs';
/** @import { Manifest, ManifestEntry } from '../types.js' */
/** @import { CheckReport } from '../types/t5.js' */
/** @import { ProjectState } from './projects.mjs' */

/** The fields a suite keeps of its own; every other one is its project's. */
const OWN = new Set([
  'suite',
  'base',
  'manifest',
  'runPath',
  'checkPath',
  'error',
  'reload',
  'queued',
  'batches',
  'measure',
]);

/**
 * The project's state, for a suite's or the project's own.
 * @param {ProjectState} S
 * @returns {ProjectState}
 */
export const baseOf = (S) => S.base ?? S;

/**
 * The `suite` key events and answers carry for a suite's state; none for the project's.
 * @param {ProjectState} S
 */
export const suiteTag = (S) => (S.suite ? { suite: S.suite } : {});

/**
 * Write the run manifest of `manifestPath` and load it into `S` (`runPath`, `manifest`), or say
 * why not (`error`). Without the store lock it goes to the server's temporary folder.
 * @param {ProjectState} S
 * @param {string} manifestPath
 */
export function loadRun(S, manifestPath) {
  try {
    const r = writeRunManifest(
      S.P,
      manifestPath,
      S.lock ? {} : { dir: join(tmpdir(), `pxsig-serve-${process.pid}`, S.name) }
    );
    S.runPath = r.path;
    S.manifest = r.manifest;
    // Loaded: an earlier failure no longer applies.
    delete S.error;
  } catch (e) {
    S.manifest = { stories: [] };
    S.runPath = null;
    // writeRunManifest throws Errors (an unreadable manifest, a bad config).
    S.error = /** @type {Error} */ (e).message;
  }
}

/**
 * The project's suites: the configured ones in config order, then any other manifest in the store.
 * @param {ProjectState} S
 * @returns {string[]}
 */
export function suiteNames(S) {
  const { P } = baseOf(S);
  const names = new Set(Object.keys(P.config?.suites ?? {}));
  try {
    for (const f of readdirSync(P.store.root)) {
      const m = f.match(/^manifest\.(.+)\.json$/);
      if (m) names.add(m[1]);
    }
  } catch {
    // no store yet
  }
  return [...names];
}

/**
 * A suite's committed manifest, or null when it has none (configured, never built).
 * @param {ProjectState} S
 * @param {string} name one of `suiteNames`
 * @returns {Manifest | null}
 */
const manifestOf = (S, name) =>
  /** @type {Manifest | null} */ (readJson(baseOf(S).P.manifestPath(name), null));

/**
 * A suite's report, or null before its first check.
 * @param {ProjectState} S
 * @param {string} name one of `suiteNames`
 * @returns {CheckReport | null}
 */
const reportOf = (S, name) =>
  /** @type {CheckReport | null} */ (
    readJson(join(baseOf(S).P.store.reports, `check-${name}.json`), null)
  );

/**
 * The state of the project's suite `name`, or null when the project has no such suite. Opened
 * once, then kept; its run manifest is loaded again unless a check is running (one that is keeps
 * the manifest it started with).
 * @param {ProjectState} S
 * @param {string} name
 * @returns {ProjectState | null}
 */
export function suiteOf(S, name) {
  const base = baseOf(S);
  let view = base.suites?.get(name);
  if (!view) {
    if (!suiteNames(base).includes(name)) return null;
    /** @type {Record<string, unknown>} */
    const own = {
      suite: name,
      base,
      manifest: { stories: [] },
      runPath: null,
      checkPath: join(base.P.store.reports, `check-${name}.json`),
      error: undefined,
      queued: new Set(),
      batches: new Map(),
      measure: false,
    };
    view = /** @type {ProjectState} */ (
      /** @type {unknown} */ (
        new Proxy(own, {
          /** @returns {unknown} */
          get: (t, k) =>
            /** @type {unknown} */ (
              OWN.has(/** @type {string} */ (k))
                ? t[/** @type {string} */ (k)]
                : Reflect.get(base, k)
            ),
          set: (t, k, v) =>
            OWN.has(/** @type {string} */ (k))
              ? ((t[/** @type {string} */ (k)] = v), true)
              : Reflect.set(base, k, v),
          deleteProperty: (t, k) =>
            OWN.has(/** @type {string} */ (k))
              ? ((t[/** @type {string} */ (k)] = undefined), true)
              : Reflect.deleteProperty(base, k),
        })
      )
    );
    const v = view;
    own.reload = () => loadRun(v, base.P.manifestPath(name));
    (base.suites ??= new Map()).set(name, view);
  }
  if (!base.running) view.reload();
  return view;
}

/**
 * The state a request means within its project: the suite it names (`suite`; 404 when the project
 * has none of that name), else the suite whose manifest has its `id` when the project's own does
 * not, else the project's.
 * @param {ProjectState} S
 * @param {{ suite?: unknown, id?: unknown }} [req]
 * @returns {ProjectState}
 */
export function forRequest(S, { suite, id } = {}) {
  if (suite != null) {
    if (typeof suite !== 'string') throw httpError(400, 'bad suite');
    const view = suiteOf(S, suite);
    if (!view)
      throw httpError(
        404,
        `project "${S.name}" has no suite "${suite.slice(0, 80)}" (suites: ${suiteNames(S).join(', ') || 'none'})`
      );
    return view;
  }
  if (typeof id !== 'string' || S.manifest.stories.some((e) => e.id === id)) return S;
  const name = suiteNames(S).find((n) => manifestOf(S, n)?.stories?.some((e) => e.id === id));
  return (name && suiteOf(S, name)) || S;
}

/**
 * Every entry of the project's suites, from their committed manifests.
 * @param {ProjectState} S
 * @returns {ManifestEntry[]}
 */
export const suiteEntries = (S) => suiteNames(S).flatMap((n) => manifestOf(S, n)?.stories ?? []);

/**
 * The entry `id` in the project's manifest or one of its suites'.
 * @param {ProjectState} S
 * @param {string} id
 */
export const entryIn = (S, id) =>
  baseOf(S).manifest.stories.find((e) => e.id === id) ?? suiteEntries(S).find((e) => e.id === id);

/**
 * The ids of every entry the project has, in its manifest and its suites': a rejection of any of
 * them is not of an entry gone.
 * @param {ProjectState} S
 */
export const knownIds = (S) =>
  new Set([...baseOf(S).manifest.stories, ...suiteEntries(S)].map((e) => e.id));

/**
 * One suite as `GET /__pxsig/suites` lists it: whether the config names it, its widths (a width
 * suite), whether its manifest is built and how many entries it has, and its report's time and
 * summary (null before its first check).
 * @param {ProjectState} S
 * @param {string} name one of `suiteNames`
 */
export function suiteBrief(S, name) {
  const { P } = baseOf(S);
  const m = manifestOf(S, name);
  const check = reportOf(S, name);
  return {
    name,
    configured: Object.hasOwn(P.config.suites ?? {}, name),
    widths: suiteWidths(P.config, name),
    manifest: !!m,
    entries: m?.stories?.length ?? 0,
    report: check ? { generatedAt: check.generatedAt ?? null, summary: check.summary ?? {} } : null,
  };
}

/**
 * The dashboard data's `suites`: each suite's brief, its report and the report's width groups
 * (`groups`, null when it has none).
 * @param {ProjectState} S
 */
export const suitesData = (S) =>
  Object.fromEntries(
    suiteNames(S).map((name) => {
      const check = reportOf(S, name);
      return [
        name,
        {
          ...suiteBrief(S, name),
          check,
          groups: /** @type {{ groups?: unknown }} */ (check ?? {}).groups ?? null,
        },
      ];
    })
  );

/**
 * One suite as `GET /__pxsig/suite` answers it: its manifest's entries (`stories`, `skipped`) and
 * its report.
 * @param {ProjectState} S
 * @param {string} name one of `suiteNames`
 */
export function suiteDetail(S, name) {
  const m = manifestOf(S, name);
  return {
    project: S.name,
    ...suiteBrief(S, name),
    stories: m?.stories ?? [],
    skipped: m?.skipped ?? [],
    check: reportOf(S, name),
  };
}

/**
 * The next state with queued checks once a run ends: the one that ran, then its project, then
 * each suite.
 * @param {ProjectState} S
 * @returns {ProjectState | null}
 */
export function nextQueued(S) {
  const base = baseOf(S);
  return [S, base, ...(base.suites?.values() ?? [])].find((x) => x.queued.size) ?? null;
}

/**
 * The checks queued in the project and its suites.
 * @param {ProjectState} S
 */
export const queuedCount = (S) =>
  [...(S.suites?.values() ?? [])].reduce((n, x) => n + x.queued.size, S.queued.size);

/**
 * A check's projects, for a `suite` it names: each one's state of that suite; 404 when none has
 * it. Without `suite`, the projects as they are.
 * @param {ProjectState[]} targets
 * @param {{ suite?: unknown, id?: unknown }} body
 * @returns {ProjectState[]}
 */
export function suiteTargets(targets, body) {
  if (body.suite == null) return targets;
  if (typeof body.suite !== 'string') throw httpError(400, 'bad suite');
  const name = body.suite;
  const views = targets.flatMap((S) => suiteOf(S, name) ?? []);
  if (views.length) return views;
  // One project: its 404, which lists its suites.
  if (targets.length === 1) return [forRequest(targets[0], { suite: name })];
  throw httpError(404, `no project has a suite "${name.slice(0, 80)}"`);
}
