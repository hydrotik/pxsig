/**
 * psig-header.mjs — the start of a `.psig` (docs/spec.md section 5), for lib/psig.mjs and
 * lib/integrity/sig-read.mjs: the prefix, the container version this reader knows and the header
 * JSON. Not part of `pxsig/psig`.
 */
/** @import { PsigHeader } from '../types.js' */

/** "PSIG", the u16 LE container version and the u32 LE header length. */
export const PREFIX = 10;
/** The container version this reader knows (bytes 4..6). */
const CONTAINER = 1;

/**
 * Whether the first bytes are "PSIG" and a container version this reader knows.
 * @param {Buffer} pre
 */
export const knownPrefix = (pre) =>
  pre.length >= PREFIX &&
  pre.toString('latin1', 0, 4) === 'PSIG' &&
  pre.readUInt16LE(4) === CONTAINER;

/**
 * A section table entry a reader can use: an object with a name and a whole, non-negative length.
 * @param {unknown} s
 */
const usable = (s) =>
  !!s &&
  typeof s === 'object' &&
  typeof (/** @type {{ name?: unknown }} */ (s).name) === 'string' &&
  Number.isSafeInteger(/** @type {{ length?: unknown }} */ (s).length) &&
  /** @type {{ length: number }} */ (s).length >= 0;

/**
 * The header JSON, or null when it does not parse, is not an object, has an `encryption` other
 * than `"none"` (a missing one included, as the engine refuses it), or a `sections` that is not a
 * list of usable entries. A header without `sections` reads; it has no section to return.
 * @param {Buffer} bytes
 * @returns {PsigHeader | null}
 */
export function parseHeader(bytes) {
  try {
    // The header pxsig's engine wrote (docs/spec.md section 5).
    const h = /** @type {PsigHeader | null} */ (JSON.parse(bytes.toString('utf8')));
    if (!h || typeof h !== 'object' || h.encryption !== 'none') return null;
    if (h.sections !== undefined && !(Array.isArray(h.sections) && h.sections.every(usable)))
      return null;
    return h;
  } catch {
    return null;
  }
}

/**
 * The header of a `.psig` already read whole; null when it isn't one this reader can read.
 * @param {Buffer} buf
 * @returns {PsigHeader | null}
 */
export function headerOf(buf) {
  if (!knownPrefix(buf)) return null;
  const len = buf.readUInt32LE(6);
  if (PREFIX + len > buf.length) return null;
  return parseHeader(buf.subarray(PREFIX, PREFIX + len));
}
