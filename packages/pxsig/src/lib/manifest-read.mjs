/**
 * manifest-read.mjs — a committed manifest, read with its entries' `id` and `sig` checked. The
 * manifest is a file a pull request can change, and pxsig joins each `id` into file names in the
 * store (`<id>.png` renders, report images) and reads and writes each `sig` as a baseline. An entry
 * whose `id` is not one file name, or whose `sig` is not a baseline file inside the workspace, the
 * store or `srcRoot` (with symbolic links followed too), makes the whole manifest a SetupError that
 * names the entry.
 */
import { lstatSync, realpathSync } from 'node:fs';
import * as nodePath from 'node:path';
import { readJson } from './files.mjs';
import { isFileNameId } from './entry-id.mjs';
import { shortPath } from './paths.mjs';
import { SetupError } from './workspace/core.mjs';
/** @import { Project } from '../types.js' */

/** @typedef {Pick<Project, 'workspaceRoot'> & Partial<Pick<Project, 'srcRoot'>> & { store: Pick<Project['store'], 'root'> }} ManifestRoots */
/**
 * How paths are resolved: the path module (node's, or `path.win32` in a test), and `real`, the
 * path with every symbolic link followed (identity in a test).
 * @typedef {{ path: Pick<typeof nodePath, 'resolve' | 'relative' | 'isAbsolute' | 'sep'>, real: (abs: string) => string | null }} PathIo
 */

/**
 * The file system's resolver: an existing path's real path, else its nearest existing folder's
 * real path with the rest appended (where a write would land). Null for a final link that does
 * not resolve. Each path and folder is resolved once per resolver, so a manifest's entries cost
 * one `lstat` each, plus one `realpath` per folder and one per root.
 * @returns {PathIo}
 */
export function fsPathIo() {
  /** @type {Map<string, string>} */
  const dirs = new Map();
  /** Every path resolved, a root included: each is resolved once. */
  /** @type {Map<string, string | null>} */
  const reals = new Map();
  /** @param {string} dir @returns {string} */
  const realDir = (dir) => {
    let r = dirs.get(dir);
    if (r !== undefined) return r;
    try {
      r = realpathSync(dir);
    } catch {
      const up = nodePath.dirname(dir);
      r = up === dir ? dir : nodePath.join(realDir(up), nodePath.basename(dir));
    }
    dirs.set(dir, r);
    return r;
  };
  return {
    path: nodePath,
    real: (abs) => {
      const known = reals.get(abs);
      if (known !== undefined) return known;
      let link = false;
      try {
        link = lstatSync(abs).isSymbolicLink();
      } catch {
        // nothing there yet: where a write would land
      }
      /** @type {string | null} */
      let r;
      if (!link) r = nodePath.join(realDir(nodePath.dirname(abs)), nodePath.basename(abs));
      else
        try {
          r = realpathSync(abs);
        } catch {
          r = null;
        }
      reals.set(abs, r);
      return r;
    },
  };
}

/**
 * Whether `abs` is inside `root` (not `root` itself).
 * @param {PathIo['path']} path
 * @param {string} root
 * @param {string} abs
 */
const inside = (path, root, abs) => {
  const rel = path.relative(root, abs);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
};

/**
 * What is wrong with an entry's `id` or `sig`, or null when both are safe to use in a path. A
 * `sig` (workspace-relative, or absolute when the store or srcRoot is elsewhere) must be inside
 * the workspace, the store or srcRoot both as written and with symbolic links followed.
 * @param {ManifestRoots} P
 * @param {{ id?: unknown, sig?: unknown }} e
 * @param {PathIo} [io]
 * @returns {string | null}
 */
export function entryPathProblem(P, e, io = fsPathIo()) {
  if (typeof e.id === 'string' && /\p{Cs}/u.test(e.id))
    return 'has an id that is not valid Unicode (a lone surrogate)';
  if (!isFileNameId(e.id)) return 'has an id that is not a single file name';
  const sig = e.sig;
  if (typeof sig !== 'string' || !/\.(psig|pxsig\.json)$/i.test(sig))
    return 'has a sig that is not a .psig or .pxsig.json file';
  const { path, real } = io;
  const roots = [P.workspaceRoot, P.store.root, P.srcRoot].filter((r) => typeof r === 'string');
  const abs = path.resolve(P.workspaceRoot, sig);
  if (!roots.some((root) => inside(path, root, abs)))
    return 'has a sig outside the workspace, the store and srcRoot';
  const to = real(abs);
  if (to === null || !roots.some((root) => inside(path, real(root) ?? root, to)))
    return 'has a sig that a symbolic link leads outside the workspace, the store and srcRoot';
  return null;
}

/**
 * A string in double quotes, every control character escaped (`JSON.stringify` leaves U+007F-009F
 * as they are, and a terminal acts on some of them).
 * @param {string} s
 */
export const quoted = (s) =>
  JSON.stringify(s).replace(
    /[\x7f-\x9f]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  );

/**
 * The manifest, after checking every entry's `id` and `sig` (`entryPathProblem`).
 * @template T
 * @param {ManifestRoots} P
 * @param {T} manifest
 * @param {string} path where it was read, for the error
 * @param {PathIo} [io] a resolver to share with other checks (`fsPathIo`)
 * @returns {T}
 */
export function checkManifest(P, manifest, path, io = fsPathIo()) {
  const stories = /** @type {{ stories?: unknown }} */ (manifest ?? {}).stories;
  if (!Array.isArray(stories)) return manifest;
  for (const e of /** @type {({ id?: unknown, sig?: unknown } | null)[]} */ (stories)) {
    const why = entryPathProblem(P, e ?? {}, io);
    if (why)
      throw new SetupError(
        `${shortPath(P.workspaceRoot, path)}: entry ${quoted(String(e?.id))} ${why}`
      );
  }
  return manifest;
}

/**
 * A manifest file's value, checked (`checkManifest`), or `fallback` when it is missing or does not
 * parse. The value is otherwise unchecked: the caller says what it holds.
 * @param {ManifestRoots & { manifestPath: Project['manifestPath'] }} P
 * @param {string} [path]
 * @param {unknown} [fallback]
 * @returns {unknown}
 */
export const readManifest = (P, path = P.manifestPath(), fallback = null) =>
  checkManifest(P, readJson(path, fallback), path);
