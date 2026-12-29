/**
 * serve/entry-paths.mjs — an entry's `id` and `sig` checked again (lib/manifest-read.mjs) when a
 * decision reads or writes its baseline. The loaded manifest was checked when it was read (a
 * suite's is kept until its file changes: serve/suites.mjs), and a symbolic link made since at the
 * baseline's path could lead it out of the workspace, the store and srcRoot.
 */
import { entryPathProblem } from '../lib/manifest-read.mjs';
import { httpError } from './http.mjs';
/** @import { ManifestEntry } from '../types.js' */
/** @import { ProjectState } from './projects.mjs' */

/**
 * Refuses (409) the entry when its `id` or `sig` fails the check.
 * @param {ProjectState} S
 * @param {ManifestEntry} e
 */
const refuse = (S, e) => {
  const why = entryPathProblem(S.P, e);
  if (why) throw httpError(409, `${e.id} ${why}: nothing was written`);
  return e;
};

/**
 * The entry `id` of the loaded manifest, checked: 404 when there is none, 409 when it fails.
 * @param {ProjectState} S
 * @param {string} id
 */
export function checkedEntry(S, id) {
  const e = S.manifest.stories.find((s) => s.id === id);
  if (!e) throw httpError(404, `unknown entry ${id}`);
  return refuse(S, e);
}

/**
 * Refuses (409) the entry `id` of the loaded manifest when it fails the check; an id the manifest
 * does not have passes (a reject names no baseline it reads).
 * @param {ProjectState} S
 * @param {string} id
 */
export function refuseUnsafeEntry(S, id) {
  const e = S.manifest.stories.find((s) => s.id === id);
  if (e) refuse(S, e);
}
