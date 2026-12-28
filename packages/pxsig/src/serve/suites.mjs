/**
 * serve/suites.mjs — a project's suites in the server (docs/server.md, "Suites"). A suite is one
 * the config names (`suites.<name>`, the built-in `responsive` when the project has widths) or a
 * `manifest.<name>.json` in the store. Each gets a state over its project's (`suiteOf`): its own
 * manifest, run manifest, report (`reports/check-<name>.json`) and check queue; every other field
 * (the store lock, review.json and its decisions' chain, the running check, integrity) is the
 * project's, read and written through. So one check runs at a time per project, whichever manifest
 * it checks, and every guard a decision passes is the project's. A width entry's id is unique
 * (`@<mode>-<width>`), but a mode suite's ids can be the project's too (a suite that includes a mode
 * the project's manifest has): every manifest renders into the same `latest/<id>.png`, so a
 * decision is judged in the manifest the request names (`forRequest`: a suite, else the
 * project's), on that manifest's own row, and only while the render on disk is the one that row
 * is about (`refuseOtherRender`, by sha256). A name is used in a path only once it is one of
 * `suiteNames`.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { keptRead, readJsonKept } from '../lib/files.mjs';
import { readManifest } from '../lib/manifest-read.mjs';
import { withCauses } from '../lib/mask-words.mjs';
import { suiteWidths } from '../lib/responsive.mjs';
import { SetupError, writeRunManifest } from '../lib/workspace.mjs';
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
    // A SetupError says what is wrong without a path; a file system error names one: its code only.
    S.error =
      e instanceof SetupError
        ? e.message
        : `could not write the run manifest (${/** @type {NodeJS.ErrnoException} */ (e).code ?? 'error'})`;
  }
}

/**
 * The project's suites: the configured ones in config order, then any other manifest in the store.
 * @param {ProjectState} S
 * @returns {string[]}
 */
export function suiteNames(S) {
  const { P } = baseOf(S);
  // A config key that is no file name (a `/`, `..`) is never used in a path.
  const names = new Set(
    Object.keys(P.config?.suites ?? {}).filter((n) => /^[\w-][\w.-]*$/.test(n) && !n.includes('..'))
  );
  try {
    for (const f of readdirSync(P.store.root)) {
      const m = f.match(/^manifest\.(.+)\.json$/);
      if (m) names.add(m[1]);
    }
  } catch {
    // no store yet
  }
  // A suite gone from the config and the store drops its cached manifest (`manifestOf`).
  const kept = new Set([...names].map((n) => P.manifestPath(n)));
  for (const path of manifests.keys())
    if (dirname(path) === P.store.root && !kept.has(path)) manifests.delete(path);
  return [...names];
}

/** Each suite manifest read, by path, with the file's stat when it was read. */
/** @type {Map<string, { key: string, value: Manifest | null }>} */
const manifests = new Map();

/**
 * A suite's committed manifest, or null when it has none (configured, never built) or when an
 * entry fails the path check (lib/manifest-read.mjs): the suite's own state says why (`loadRun`).
 * The checked value is kept between reads (lib/files.mjs `keptRead`): a decision, an image request
 * and a `/data` answer each look an id up in every suite's manifest. It is read and checked again
 * once the file or the project's roots change, not when a symbolic link elsewhere does: what
 * reads or writes an entry's baseline checks the entry again (serve/entry-paths.mjs,
 * serve/pages.mjs). Read only.
 * @param {ProjectState} S
 * @param {string} name one of `suiteNames`
 * @returns {Manifest | null}
 */
export const manifestOf = (S, name) => {
  const { P } = baseOf(S);
  const read = (/** @type {string} */ path) => {
    try {
      return /** @type {Manifest | null} */ (readManifest(P, path));
    } catch (e) {
      if (!(e instanceof SetupError)) throw e;
      return null;
    }
  };
  const roots = `${P.workspaceRoot}:${P.store.root}:${P.srcRoot}`;
  return keptRead(manifests, P.manifestPath(name), read, roots) ?? null;
};

/**
 * A suite's report, or null before its first check. Kept between reads, as `manifestOf` is.
 * @param {ProjectState} S
 * @param {string} name one of `suiteNames`
 * @returns {CheckReport | null}
 */
const reportOf = (S, name) =>
  /** @type {CheckReport | null} */ (readJsonKept(baseOf(S).P.store.check(name), null));

/**
 * The state of the project's suite `name`, or null when the project has no such suite. Opened
 * once, then kept; its run manifest is loaded again once its manifest file changes or the store
 * lock is taken or lost, unless a check is running (one that is keeps the manifest it started
 * with).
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
      checkPath: base.P.store.check(name),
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
    const path = base.P.manifestPath(name);
    /** The manifest file's stat, and whether the lock was held, when it last loaded. */
    /** @type {Map<string, { key: string, value: true }>} */
    const loaded = new Map();
    own.reload = ({ ifChanged = false } = {}) => {
      if (!ifChanged) loaded.clear();
      const load = () => (loadRun(v, path), /** @type {const} */ (true));
      // No manifest file: loadRun says so.
      if (!keptRead(loaded, path, load, String(!!base.lock))) load();
      // One that did not load is tried again on the next lookup.
      if (v.error !== undefined) loaded.clear();
    };
    (base.suites ??= new Map()).set(name, view);
  }
  if (!base.running) view.reload({ ifChanged: true });
  return view;
}

/** @param {string | null} name a suite, or null for the project's own manifest */
const fileOf = (name) => (name ? `manifest.${name}.json` : 'manifest.json');

/**
 * The manifests of the project that have the entry `id`: null for the project's own, else the
 * suite's name.
 * @param {ProjectState} S
 * @param {string} id
 * @returns {(string | null)[]}
 */
export function manifestsWith(S, id) {
  const base = baseOf(S);
  return [
    ...(base.manifest.stories.some((e) => e.id === id) ? [null] : []),
    ...suiteNames(base).filter((n) => manifestOf(base, n)?.stories?.some((e) => e.id === id)),
  ];
}

/**
 * The state a decision means within its project (`decide`, `approve-story`): the suite a non-empty
 * `suite` names (404 when the project has none of that name, or when its manifest lacks the
 * `id`); without one (absent, null or ""), the project's own manifest: an `id`
 * only a suite's manifest has is 404 there, saying which suite has it.
 * @param {ProjectState} S
 * @param {{ suite?: unknown, id?: unknown }} [body]
 * @returns {ProjectState}
 */
export function forRequest(S, body = {}) {
  const base = baseOf(S);
  const { suite, id } = body;
  if (suite != null && typeof suite !== 'string') throw httpError(400, 'bad suite');
  if (suite) {
    const view = suiteOf(base, suite);
    if (!view)
      throw httpError(
        404,
        `project "${base.name}" has no suite "${suite.slice(0, 80)}" (suites: ${suiteNames(base).join(', ') || 'none'})`
      );
    if (typeof id === 'string' && !manifestsWith(base, id).includes(suite))
      throw httpError(404, `${id} is not in suite ${suite}`);
    return view;
  }
  if (typeof id === 'string' && !base.manifest.stories.some((e) => e.id === id)) {
    const homes = manifestsWith(base, id);
    if (homes.length)
      throw httpError(
        404,
        `${id} is not in manifest.json: it is in suite ${homes.join(', ')}; name it with \`suite\``
      );
  }
  return base;
}

/**
 * For an entry in more than one of the project's manifests: every manifest's check writes the same
 * `latest/<id>.png`, so a decision acts on the render on disk only when it is the very render the
 * targeted manifest's verdict is about. Its row records that render's sha256 (`renderSha256`,
 * lib/rows.mjs); no row, no hash, or other bytes on disk is 409. A row of a render that failed is
 * about the failure, not an image, and is let through (approve refuses it on its own). An entry
 * in one manifest is never refused here.
 * @param {ProjectState} S
 * @param {string} id
 */
export function refuseOtherRender(S, id) {
  if (manifestsWith(baseOf(S), id).length < 2) return;
  const file = fileOf(S.suite ?? null);
  const says = renderVsRow(S, id);
  if (says === 'no-row')
    throw httpError(
      409,
      `${id} has no verdict in ${file}, and another manifest renders this id too: check it there before deciding it`
    );
  if (says === 'other' || says === 'no-render')
    throw httpError(
      409,
      `${id}: the render on disk is not the one its verdict in ${file} is about (another manifest renders this id too); re-check it there before deciding it`
    );
}

/**
 * Whether the render on disk (`latest/<id>.png`) is the one the entry's row in `S`'s report is
 * about: `ok`, or for a row of a render that failed (about the failure, not an image: approve
 * refuses it on its own); `no-row` when the report has none; `no-render` when there is no file;
 * `other` when the row records no render hash (`renderSha256`) or another one than the file's.
 * @param {ProjectState} S
 * @param {string} id
 * @returns {'ok' | 'no-row' | 'no-render' | 'other'}
 */
export function renderVsRow(S, id) {
  const rep = /** @type {CheckReport | null} */ (readJsonKept(S.checkPath, null));
  const row = rep?.rows?.find((r) => r.id === id);
  if (!row) return 'no-row';
  if (row.error) return 'ok';
  let onDisk = null;
  try {
    onDisk = createHash('sha256')
      .update(readFileSync(join(baseOf(S).P.store.latest, `${id}.png`)))
      .digest('hex');
  } catch {
    return 'no-render';
  }
  return row.renderSha256 && row.renderSha256 === onDisk ? 'ok' : 'other';
}

/**
 * Whether the entry `id` waits in a check queue of its project or one of its suites: a decision
 * on it now would be judged on the row that check replaces.
 * @param {ProjectState} S
 * @param {string} id
 */
export const queuedAnywhere = (S, id) => {
  const base = baseOf(S);
  return [base, ...(base.suites?.values() ?? [])].some((x) => x.queued.has(id));
};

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
      const check = withCauses(reportOf(S, name));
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
    check: withCauses(reportOf(S, name)),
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
