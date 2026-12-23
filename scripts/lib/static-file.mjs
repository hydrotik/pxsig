// The path check of the examples' static server (examples/shared.mjs serveStatic).

/**
 * The file under `root` a request path names, or the status to answer instead: 400 for a malformed
 * escape, 403 for anything outside `root` (a sibling folder whose name starts with root's
 * included). It runs in serveStatic's child as its source, so it uses only its arguments.
 * @param {import('node:path').PlatformPath} path
 * @param {string} root  absolute, resolved
 * @param {string} pathname  the request URL's pathname, still escaped
 * @returns {string | 400 | 403}
 */
export function staticFile(path, root, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return 400;
  }
  const f = path.resolve(root, '.' + rel);
  return f === root || f.startsWith(root + path.sep) ? f : 403;
}
