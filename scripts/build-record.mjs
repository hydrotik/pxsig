#!/usr/bin/env node
/**
 * build-record.mjs — writes `BUILD.json` beside a built dashboard: how the bundle that ships in
 * the pxsig package was built. The dashboard's `build` script runs it after Vite.
 *
 *   node scripts/build-record.mjs [<dashboard dir>]
 *
 * The folder defaults to PXSIG_DASHBOARD_OUT, else packages/pxsig/dist/dashboard. The record:
 *   adapter       the UI adapter's name (build-config.mjs chooses it the same way as the build)
 *   pxsig         the pxsig version the bundle is for (packages/pxsig/package.json): `pxsig serve`
 *                 serves a build in PXSIG_DASHBOARD_DIR only for that version (lib/dashboard-dir.mjs)
 *   commit        the full sha of this checkout, `dirty`, whether it had uncommitted changes
 *                 under the paths that feed the build (lib/build-identity.mjs FEEDS), and
 *                 `changes`, their sha256; all null outside a git checkout. Serve and doctor
 *                 compare them with the checkout's
 *   designSystem  for PXSIG_DS_SOURCE when it is the top of a git checkout: its commit, whether
 *                 the working tree had changes, and its pnpm-lock.yaml's sha256; otherwise null
 *   lockSha256    this repository's pnpm-lock.yaml sha256
 *   node          the Node version that ran the build
 *   builtAt       SOURCE_DATE_EPOCH when set, else now (ISO 8601, UTC)
 *   bundled       the third-party packages in the bundle: name, version, licence and `files`
 *                 (the files under the dashboard each is in). Taken from the build's module graph
 *                 (the output folder's .bundled.json, which vite.config.mjs's bundle-sbom.mjs
 *                 `bundledGraphPlugin` writes and this script removes), else from the module paths
 *                 in the bundle (scripts/bundle-sbom.mjs, which reads the list back for the release
 *                 SBOM)
 * No path, URL or user name is recorded. Exit 1 on a failure.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveAdapter } from '../packages/dashboard/build-config.mjs';
import { pxsigSource, sourceFields } from '../packages/pxsig/src/lib/build-identity.mjs';
import { dashboardPackages, GRAPH_FILE } from './bundle-sbom.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
/** The pxsig version this checkout builds the dashboard for. */
const PXSIG = /** @type {{ version: string }} */ (
  JSON.parse(readFileSync(join(repo, 'packages', 'pxsig', 'package.json'), 'utf8'))
).version;

/** @param {string} file @returns {string | null} */
export const sha256File = (file) =>
  existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex') : null;

/**
 * A folder's git commit and whether its working tree has changes, or null when the folder is not
 * the top of a git checkout (or git is not installed).
 * @param {string} dir
 * @returns {{ commit: string, dirty: boolean } | null}
 */
export function gitState(dir) {
  /** @param {string[]} args */
  const git = (...args) =>
    execFileSync('git', ['-C', dir, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  try {
    if (realpathSync(git('rev-parse', '--show-toplevel')) !== realpathSync(dir)) return null;
    return { commit: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain') !== '' };
  } catch {
    return null;
  }
}

/**
 * The module graph's package list the build left in `outDir` (bundle-sbom.mjs GRAPH_FILE), or null.
 * @param {string} outDir
 * @returns {import('./bundle-sbom.mjs').GraphPackage[] | null}
 */
export function graphList(outDir) {
  const file = join(outDir, GRAPH_FILE);
  // bundle-sbom.mjs graphPackages, as JSON: name, version, licence, files.
  return existsSync(file)
    ? /** @type {import('./bundle-sbom.mjs').GraphPackage[]} */ (
        JSON.parse(readFileSync(file, 'utf8'))
      )
    : null;
}

/**
 * The record for a dashboard built into `outDir`.
 * @param {object} o
 * @param {string} o.outDir
 * @param {string} o.adapter            the adapter's name
 * @param {string} [o.dsSource]         PXSIG_DS_SOURCE
 * @param {string} [o.lockFile]         this repository's pnpm-lock.yaml
 * @param {string} [o.sourceDateEpoch]  SOURCE_DATE_EPOCH (seconds)
 * @param {string} [o.base]             the folder the build ran in (module paths are relative to it)
 * @param {import('../packages/pxsig/src/lib/build-identity.mjs').SourceState | null} [o.source]  this checkout's state (pxsigSource)
 * @param {import('./bundle-sbom.mjs').GraphPackage[] | null} [o.graph]  the module graph's packages (graphList); null: read from the bundle's module paths
 */
export function buildRecord({
  outDir,
  adapter,
  dsSource,
  lockFile = join(repo, 'pnpm-lock.yaml'),
  sourceDateEpoch,
  base,
  source = pxsigSource(),
  graph = graphList(outDir),
}) {
  const ds = dsSource && existsSync(dsSource) ? gitState(dsSource) : null;
  const when = sourceDateEpoch ? new Date(Number(sourceDateEpoch) * 1000) : new Date();
  return {
    adapter,
    pxsig: PXSIG,
    ...sourceFields(source),
    designSystem:
      ds && dsSource ? { ...ds, lockSha256: sha256File(join(dsSource, 'pnpm-lock.yaml')) } : null,
    lockSha256: sha256File(lockFile),
    node: process.version,
    builtAt: when.toISOString(),
    // From the module graph with the files each package is in; else from the bundle's module
    // paths, which bundle-sbom.mjs reads again for the files.
    bundled: graph
      ? graph.map(({ name, version, license, files }) => ({ name, version, license, files }))
      : dashboardPackages(outDir, base).packages.map(({ name, version, license }) => ({
          name,
          version,
          license: license ?? null,
        })),
  };
}

/**
 * The record as JSON, one `bundled` entry per line.
 * @param {ReturnType<typeof buildRecord>} record
 */
export const format = (record) =>
  `${JSON.stringify({ ...record, bundled: [] }, null, 2).replace(
    '"bundled": []',
    `"bundled": [\n${record.bundled.map((b) => `    ${JSON.stringify(b)}`).join(',\n')}\n  ]`
  )}\n`;

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const outDir = resolve(
    process.argv[2] ??
      process.env.PXSIG_DASHBOARD_OUT ??
      join(repo, 'packages', 'pxsig', 'dist', 'dashboard')
  );
  try {
    const record = buildRecord({
      outDir,
      adapter: resolveAdapter({ cwd: process.env.INIT_CWD ?? process.cwd() }).name,
      dsSource: process.env.PXSIG_DS_SOURCE,
      sourceDateEpoch: process.env.SOURCE_DATE_EPOCH,
    });
    writeFileSync(join(outDir, 'BUILD.json'), format(record));
    rmSync(join(outDir, GRAPH_FILE), { force: true });
    const unknown = record.bundled.filter((b) => !b.version || !b.license).map((b) => b.name);
    const ds = record.designSystem;
    console.log(
      `[build-record] BUILD.json: adapter ${record.adapter}, ${record.bundled.length} bundled packages` +
        (record.commit
          ? `, pxsig ${record.commit}${record.dirty ? ` (with uncommitted changes ${String(record.changes).slice(0, 7)})` : ''}`
          : `, pxsig ${record.pxsig} (no checkout)`) +
        (ds ? `, design system ${ds.commit}${ds.dirty ? ' (with uncommitted changes)' : ''}` : '') +
        (unknown.length ? `; no version or licence found for ${unknown.join(', ')}` : '')
    );
  } catch (e) {
    // fs, git and resolveAdapter throw an Error.
    console.error(`[build-record] ${/** @type {Error} */ (e).message}`);
    process.exit(1);
  }
}
