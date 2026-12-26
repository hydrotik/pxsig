/**
 * Where the files behind a verdict are served, under the data's `paths`: pxsig names the store's
 * folders (lib/workspace/project.mjs), the engine writes the renders and diffs in them, and the
 * server serves them, a baseline image out of its `.psig` (serve/pages.mjs). For the main check,
 * test/node-parity.test.mjs asks a server for each URL.
 *
 * An id, a tag or a scenario name is percent-encoded into the URL: a manifest's id may
 * hold `#`, `?` or `%` (lib/entry-id.mjs `isFileNameId`). `@` and `:` stay, as a path segment
 * allows them (RFC 3986), so a mode's `@<mode>` reads as it is named. The server decodes the path
 * before it routes it (serve/create.mjs), and a browser decodes a file: URL, so a static report's
 * files, written under the plain id, are found the same way.
 */
import type { Data } from './types.ts';

// A manifest's ids hold no lone surrogate (lib/manifest-read.mjs refuses one), but a scenario
// report's tag and name, and an id in a hand-edited store file, are not checked. A lone surrogate
// would make encodeURIComponent throw, so it is replaced by U+FFFD first, as String#toWellFormed
// does.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const seg = (s: string) =>
  encodeURIComponent(s.replace(LONE_SURROGATE, '\uFFFD')).replace(/%40/g, '@').replace(/%3A/g, ':');

/**
 * The store file behind a served URL (/p/<project>/renders/…) or a static one (./renders/…), as a
 * path to copy: decoded, so an id `storeFiles` encoded reads as the file is named on disk.
 */
export function storePath(store: string | undefined, url: string) {
  const rel = url.replace(/^\/p\/[^/]+\//, '').replace(/^\.\//, '');
  let path = rel;
  try {
    path = decodeURIComponent(rel);
  } catch {
    // Not one this module encoded (a `%` with no two hex digits after it, or escapes that are not UTF-8): shown as it is.
  }
  return `${store ?? '.pxsig'}/${path}`;
}

/**
 * The URL of a rejection packet's rejection.md: its store-relative folder (`reports/rejected/<id>/`)
 * under the server's `paths.rejected`, each folder name encoded as an id is.
 */
export const packetUrl = (rejected: string, folder: string) =>
  `${rejected}${folder
    .replace(/^reports\/rejected\//, '')
    .split('/')
    .map((name) => (name ? seg(name) : name))
    .join('/')}rejection.md`;

export function storeFiles(
  P: Data['paths'],
  id: string,
  scenario?: { tag: string; name: string } | null
) {
  const i = seg(id);
  if (scenario) {
    const tag = seg(scenario.tag);
    const dir = `${P.diffRoot}${tag}/${seg(scenario.name)}/${i}`;
    return {
      before: `${P.renders}${tag}/control/${i}.png`,
      after: `${P.renders}${tag}/${seg(scenario.name)}/${i}.png`,
      baseSig: `${dir}.baseline.png`,
      curSig: `${dir}.current.png`,
      heat: `${dir}.diff.png`,
      page: `${dir}.diff.html`,
    };
  }
  return {
    before: `${P.renders}base/${i}.png`,
    after: `${P.renders}latest/${i}.png`,
    baseSig: `${P.diffRoot}latest/${i}.baseline.png`,
    curSig: `${P.diffRoot}latest/${i}.current.png`,
    heat: `${P.diffRoot}latest/${i}.diff.png`,
    page: `${P.diffRoot}latest/${i}.diff.html`,
  };
}
