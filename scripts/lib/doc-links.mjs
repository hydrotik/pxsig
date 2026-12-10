/**
 * doc-links.mjs — the links in a packed Markdown file, pinned to the release it ships in.
 *
 * npm shows a package's README at the version installed, so a link to a document on `main` can
 * describe features that version does not have, and a relative link that leaves the package
 * (`../../docs/server.md`) leads nowhere on npm or in node_modules. `versionLinks` rewrites both to
 * `https://github.com/hydrotik/pxsig/blob/v<version>/…`, and an image (`![alt](path)`, an HTML
 * `src="…"`, or a `<picture>` source's single-URL `srcset="…"`) to
 * `https://raw.githubusercontent.com/hydrotik/pxsig/v<version>/…`, since npm renders a blob URL as a
 * page, not an image. An HTML `href="…"` is a link. A relative link to a file the
 * package holds stays relative. Only a `srcset="…"` written that way (lower case, quoted, no
 * spaces around `=`) whose value is one bare URL is pinned; any other spelling, a descriptor,
 * several URLs, padding or an empty value is left as written. `leftLinks` lists what a packed
 * file still has of any of these.
 *
 * Used by pack-manifest.mjs (each package's README) and sync-dashboard-source.mjs (the Markdown it
 * copies into pxsig). Zero dependencies.
 */
import { posix } from 'node:path';

export const REPO_URL = 'https://github.com/hydrotik/pxsig';
export const RAW_URL = 'https://raw.githubusercontent.com/hydrotik/pxsig';
const ON_MAIN = /https:\/\/github\.com\/hydrotik\/pxsig\/(blob|tree)\/main\//g;
const RAW_ON_MAIN = /https:\/\/raw\.githubusercontent\.com\/hydrotik\/pxsig\/main\//g;
// `](target)`: an inline link, or an image when `![alt` precedes it. A target with a title
// (`](x "t")`) is left as it is.
const LINK = /(!\[[^\]]*)?\]\(([^)\s]+)\)/g;
// An HTML `src="…"` or `href="…"` attribute, quoted.
const ATTR = /\b(src|href)=(["'])([^"'\s]+)\2/g;
// Any srcset attribute, in any case, quoted or not, with or without spaces around `=` (not
// `data-srcset`): the whole attribute, then its value.
const SRCSET = /(?<![\w-])srcset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]*))/gi;
/**
 * The value of a srcset attribute when it can be pinned: `srcset="…"` or `srcset='…'` exactly,
 * holding one bare URL; otherwise null.
 * @param {RegExpMatchArray | string[]} m a SRCSET match
 */
const oneUrl = (m) => {
  const v = m[1] ?? m[2];
  return /^srcset=["']/.test(m[0]) && v && !/[\s,]/.test(v) ? v : null;
};
// A `<picture>` source for the dark theme, on a line of its own.
const DARK_SOURCE = /^[ \t]*<source\b[^>]*prefers-color-scheme:\s*dark[^>]*>[ \t]*\r?\n/gim;
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|#|\/)/i;

/**
 * @param {string} href
 * @returns {[string, string]} the path and its `#fragment` ('' when none)
 */
const split = (href) => {
  const i = href.indexOf('#');
  return i < 0 ? [href, ''] : [href.slice(0, i), href.slice(i)];
};

/**
 * @param {string} text Markdown
 * @param {{ version: string, source: string, held: (path: string) => boolean }} o
 *   `source`: the file's path in the repository (`packages/dashboard/README.md`); `held(path)`:
 *   whether the package holds a relative link's path, as written in the file
 * @returns {string}
 */
export function versionLinks(text, { version, source, held }) {
  const ref = `v${version}`;
  /**
   * The pinned URL for `href`, or null to leave it as written.
   * @param {string} href
   * @param {boolean} image
   */
  const pin = (href, image) => {
    const [path, hash] = split(href);
    if (EXTERNAL.test(href) || !path || held(path)) return null;
    const target = posix.normalize(posix.join(posix.dirname(source), path));
    // Outside the repository: nothing on GitHub to point at.
    if (target.startsWith('../')) return null;
    return image
      ? `${RAW_URL}/${ref}/${target}${hash}`
      : `${REPO_URL}/blob/${ref}/${target}${hash}`;
  };
  return text
    .replace(ON_MAIN, `${REPO_URL}/$1/${ref}/`)
    .replace(RAW_ON_MAIN, `${RAW_URL}/${ref}/`)
    .replace(
      LINK,
      (/** @type {string} */ whole, /** @type {string} */ alt = '', /** @type {string} */ href) => {
        const url = pin(href, Boolean(alt));
        return url ? `${alt}](${url})` : whole;
      }
    )
    .replace(
      ATTR,
      (
        /** @type {string} */ whole,
        /** @type {string} */ name,
        /** @type {string} */ q,
        /** @type {string} */ href
      ) => {
        const url = pin(href, name === 'src');
        return url ? `${name}=${q}${url}${q}` : whole;
      }
    )
    .replace(SRCSET, (/** @type {string[]} */ ...m) => {
      const v = oneUrl(m);
      const url = v && pin(v, true);
      return url ? `srcset=${m[0][7]}${url}${m[0][7]}` : m[0];
    });
}

/**
 * What a packed Markdown file still links to that a reader of the package cannot follow at its
 * version: pxsig's `main` (on GitHub or raw.githubusercontent.com), or a relative path the package
 * does not hold, in a Markdown link or image or an HTML `src`/`srcset`/`href`.
 * @param {string} text
 * @param {(path: string) => boolean} held
 * @returns {string[]}
 */
export function leftLinks(text, held) {
  const out = [...text.matchAll(ON_MAIN), ...text.matchAll(RAW_ON_MAIN)].map((m) => m[0]);
  const hrefs = [
    ...[...text.matchAll(LINK)].map((m) => m[2]),
    ...[...text.matchAll(ATTR)].map((m) => m[3]),
  ];
  for (const href of hrefs) {
    const [path] = split(href);
    if (!EXTERNAL.test(href) && path && !held(path)) out.push(href);
  }
  for (const m of text.matchAll(SRCSET)) {
    const v = oneUrl(m);
    if (!v) out.push(`${m[0]} (not one URL: not pinned)`);
    else if (!EXTERNAL.test(v) && !held(split(v)[0])) out.push(v);
  }
  return out;
}

/**
 * The README npm shows: each `<picture>`'s dark-theme `<source>` line dropped. npm shows the packed
 * README with its own styles, so the packed README keeps the light `<img>` only (GitHub keeps
 * both).
 * @param {string} text
 */
export const lightOnly = (text) => text.replace(DARK_SOURCE, '');

/**
 * The dark-theme `<source>` elements a packed file still has.
 * @param {string} text
 */
export const darkSources = (text) =>
  [...text.matchAll(/<source\b[^>]*prefers-color-scheme:\s*dark[^>]*>/gi)].map((m) => m[0]);
