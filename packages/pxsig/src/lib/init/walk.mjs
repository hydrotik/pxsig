/**
 * init/walk.mjs — reading a project's files for init's detection (detect-widths.mjs) without
 * leaving the project: every root is resolved through symlinks and must be inside the project
 * folder, entries that are symlinks are never followed, and output folders are not entered.
 * Paths returned are relative to the project folder, `/`-separated.
 */
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

/** Files larger than this are skipped (bundles, generated output). */
const MAX_BYTES = 1024 * 1024;
/** A walk stops after this many files. */
const MAX_FILES = 20000;
/** Folders never entered: dependencies, build and coverage output, built Storybooks, a pxsig store. */
export const SKIP_NAMES = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  'coverage',
  'target',
  'storybook-static',
  '__pxsig__',
]);

/**
 * The project folder with symlinks resolved, or null when it does not exist.
 * @param {string} dir
 */
export function projectBase(dir) {
  try {
    return realpathSync(dir);
  } catch {
    return null;
  }
}

/**
 * A folder given relative to the project (or absolute), as a path relative to `base` once its
 * symlinks are resolved; null when it is missing or resolves outside the project.
 * @param {string} base the project folder, from projectBase
 * @param {string} rel
 * @returns {string | null} `.` for the project folder itself
 */
export function rootIn(base, rel) {
  try {
    const real = realpathSync(resolve(base, rel));
    const r = relative(base, real);
    if (r === '..' || r.startsWith(`..${sep}`) || isAbsolute(r)) return null;
    return r === '' ? '.' : r.split(sep).join('/');
  } catch {
    return null;
  }
}

/**
 * The files under `rel` whose names pass `keep`: symlinks not followed, dot folders, SKIP_NAMES and
 * `skip` not entered, at most MAX_FILES visited.
 * @param {string} base the project folder, from projectBase
 * @param {string} rel a root inside it, from rootIn
 * @param {(name: string, rel: string) => boolean} keep
 * @param {Set<string>} [skip] relative folders not to enter
 * @returns {string[]} relative paths, sorted
 */
export function files(base, rel, keep, skip = new Set()) {
  /** @type {string[]} */
  const out = [];
  let seen = 0;
  /** @param {string} r */
  const visit = (r) => {
    /** @type {import('node:fs').Dirent[]} */
    let entries;
    try {
      entries = readdirSync(join(base, r), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (seen >= MAX_FILES) return;
      const p = r === '.' ? e.name : `${r}/${e.name}`;
      if (e.isDirectory()) {
        if (SKIP_NAMES.has(e.name) || e.name.startsWith('.') || skip.has(p)) continue;
        visit(p);
      } else if (e.isFile()) {
        seen++;
        if (keep(e.name, p)) out.push(p);
      }
    }
  };
  visit(rel);
  return out;
}

/**
 * A file's text, or null when it is missing or too large.
 * @param {string} base
 * @param {string} rel
 */
export function read(base, rel) {
  try {
    const p = join(base, rel);
    if (statSync(p).size > MAX_BYTES) return null;
    return readFileSync(p, 'utf8');
  } catch {
    return null;
  }
}
