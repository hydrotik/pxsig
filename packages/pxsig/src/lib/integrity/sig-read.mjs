/**
 * integrity/sig-read.mjs — one read of a baseline for everything the ledger and `pxsig doctor`
 * need from it: whether it carries a baseline image (reconcile.mjs), its sha256 (unreviewed.mjs),
 * and whether it records text boxes and masks (text/doctor.mjs, capture/doctor.mjs). One read
 * keeps `pxsig doctor` and the dashboard's integrity data at one open per baseline.
 *
 * What a read found is cached by the file's size, mtime, ctime and inode (files.mjs `keptRead`): a
 * file changed since is read again, and nothing is kept from a file changed in the last 2 s. Only
 * these few facts are kept, never the header.
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { keptRead } from '../files.mjs';
import { headerOf } from '../psig-header.mjs';

/**
 * @typedef {object} SigFacts
 * @property {string} hash the file's sha256
 * @property {boolean} psig whether it reads as a `.psig` (psig.mjs `readHeader` is not null)
 * @property {boolean} image a baseline image section (psig.mjs `hasImage`)
 * @property {boolean} boxes a text record (a `boxes` section)
 * @property {boolean} masks masks recorded in the header
 */

/** @type {Map<string, { key: string, value: SigFacts }>} */
const cache = new Map();

/**
 * The facts of a file's bytes.
 * @param {Buffer} buf
 * @returns {SigFacts}
 */
function factsOf(buf) {
  const h = headerOf(buf);
  const sections = h?.sections ?? [];
  return {
    hash: createHash('sha256').update(buf).digest('hex'),
    psig: !!h,
    image: sections.some((s) => s.name === 'image'),
    boxes: sections.some((s) => s.name === 'boxes'),
    masks: !!h?.masks?.masks?.length,
  };
}

/**
 * A file's facts, from the cache while its stat is unchanged (files.mjs `keptRead`); null when it
 * does not exist or cannot be read.
 * @param {string} path
 * @returns {SigFacts | null}
 */
export function sigFacts(path) {
  try {
    return keptRead(cache, path, (p) => factsOf(readFileSync(p))) ?? null;
  } catch {
    return null;
  }
}

/**
 * Whether the `.psig` at `path` carries a baseline image (psig.mjs `hasImage`), cached as
 * `sigFacts` is; false when the file is missing or not a `.psig`.
 * @param {string} path
 */
export const sigHasImage = (path) => sigFacts(path)?.image ?? false;

/**
 * A file's sha256, cached as `sigFacts` is; null when it does not exist.
 * @param {string} path
 */
export const hashOf = (path) => sigFacts(path)?.hash ?? null;
