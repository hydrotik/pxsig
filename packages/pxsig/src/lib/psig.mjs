/**
 * psig.mjs — read `.psig` baselines from JS (the Rust CLI writes them; see docs/spec.md).
 *
 * "PSIG" · u16 LE container version · u32 LE header length · UTF-8 JSON header · sections.
 * Only reading lives here: the header, and the baseline image section, for the dashboard,
 * the approval classifier and the integrity ledger. Reads apply docs/spec.md's reading rules 1–3
 * to the section they return: an unknown container version, an `encryption` other than `"none"`
 * or a malformed section table is not a `.psig` this reader can read, and a section whose length
 * or sha256 does not match its table entry is not returned. Other sections are not checked, and
 * rule 5 (the `sig` section against the record) is the engine's.
 */
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { headerOf, knownPrefix, parseHeader, PREFIX } from './psig-header.mjs';
/** @import { PsigHeader } from '../types.js' */

/** The longest header read, far above any the engine writes: a longer one is refused unread. */
const MAX_HEADER = 16 * 1024 * 1024;

/**
 * The header of a `.psig` (reads only the start of the file). null when it isn't one.
 * @param {string} path
 * @returns {PsigHeader | null}
 */
export function readHeader(path) {
  let fd;
  try {
    fd = openSync(path, 'r');
    const pre = Buffer.alloc(PREFIX);
    if (readSync(fd, pre, 0, PREFIX, 0) < PREFIX || !knownPrefix(pre)) return null;
    const len = pre.readUInt32LE(6);
    // The length is the file's word: never allocate past what the file holds.
    if (len > MAX_HEADER || len > fstatSync(fd).size - PREFIX) return null;
    const head = Buffer.alloc(len);
    if (readSync(fd, head, 0, len, PREFIX) < len) return null;
    return parseHeader(head);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/**
 * One section's bytes, or null: when the file is not a `.psig` this reader can read, has no such
 * section, or the section's bytes do not match its length and sha256.
 * @param {string} path
 * @param {string} name
 * @returns {Buffer | null}
 */
export function readSection(path, name) {
  let buf;
  try {
    buf = readFileSync(path);
  } catch {
    return null;
  }
  const header = headerOf(buf);
  if (!header) return null;
  let at = PREFIX + buf.readUInt32LE(6);
  for (const s of header.sections ?? []) {
    if (s.name === name) {
      const body = buf.subarray(at, at + s.length);
      const ok =
        body.length === s.length && createHash('sha256').update(body).digest('hex') === s.sha256;
      return ok ? body : null;
    }
    at += s.length;
  }
  return null;
}

/**
 * The baseline image (PNG bytes) of a `.psig`, or null.
 * @param {string} path
 */
export const readImage = (path) => readSection(path, 'image');

/**
 * True when a `.psig` carries a baseline image (header only).
 * @param {string} path
 */
export const hasImage = (path) => !!readHeader(path)?.sections?.some((s) => s.name === 'image');
