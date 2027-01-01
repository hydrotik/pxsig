/**
 * files.mjs — how pxsig writes its records, so a crash, a full disk or a killed process never
 * leaves half of one.
 *
 * - `writeAtomic` (and `writeJson`): a whole file, written to a temporary file beside it, flushed,
 *   then renamed over the old one. A reader sees the old file or the new one, never a mix; when
 *   the write fails (no space left), the old file is untouched.
 * - `appendLine`: one line added to a log in a single write. A torn tail left by an earlier crash
 *   is closed off first, so it can never swallow the new line.
 * - `readLines`: a log's complete lines; a line that does not parse, or a last line without its
 *   newline (a write cut short), is returned apart as `torn` (integrity code `log-torn`).
 * - `tailLines`: a log's last lines, read from its end, so a long log costs what its tail costs.
 * - `readJsonFile` (throws) and `readJson` (a fallback instead): one JSON file. A UTF-8 byte order
 *   mark (Windows Notepad writes one) is skipped; a UTF-16 file is refused with a message that
 *   names the encoding.
 *
 * `fault(point)` exits at a named point when `PXSIG_FAULT` names it, and only under NODE_ENV=test:
 * the crash tests use it; it does nothing in a normal run.
 */
import {
  closeSync,
  existsSync,
  fstatSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { basename, dirname } from 'node:path';
import { insidePath } from './paths.mjs';
/** @import { TornLine } from '../types.js' */
/** @import { A11yBaseline } from '../types/t5.js' */

/**
 * Test-only: stop here as a crash would (exit 97), when PXSIG_FAULT names this point.
 * @param {string} point
 */
export function fault(point) {
  if (process.env.NODE_ENV === 'test' && process.env.PXSIG_FAULT === point) process.exit(97);
}

/**
 * A file's sha256 (hex), or null when it does not exist.
 * @param {string} path
 */
export const sha256File = (path) =>
  existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : null;

/** @param {number} ms */
export const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Write `data` to `path` whole: temp file, fsync, rename (retried while Windows holds the file).
 * @param {string} path
 * @param {string | NodeJS.ArrayBufferView} data
 * @returns {string} `path`
 */
export function writeAtomic(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    const fd = openSync(tmp, 'w');
    try {
      // node:fs types writeSync as two overloads, text or bytes; one call takes either.
      writeSync(fd, /** @type {string} */ (data));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    for (let i = 0; ; i++) {
      try {
        renameSync(tmp, path);
        return path;
      } catch (e) {
        // Windows refuses a rename while another process (a virus scanner, an editor) has the file open.
        if (
          i >= 4 ||
          !(
            /** @type {(string | undefined)[]} */ (['EPERM', 'EBUSY', 'EACCES']).includes(
              /** @type {NodeJS.ErrnoException} */ (e).code
            )
          )
        )
          throw e;
        sleep(50 * (i + 1));
      }
    }
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** Each string value well-formed: a lone surrogate becomes U+FFFD. */
const wellFormed = (/** @type {string} */ _k, /** @type {unknown} */ v) =>
  typeof v === 'string' ? v.toWellFormed() : v;

/**
 * A value as JSON text for the engine to read. A lone surrogate in a string value is written as
 * U+FFFD, not as a `\ud83d` escape: the engine's JSON reader refuses such an escape, and with it
 * the whole file. Object keys are written as they are.
 * @param {unknown} value
 * @param {boolean} [pretty] indented by two spaces
 * @returns {string}
 */
export const jsonText = (value, pretty = false) =>
  JSON.stringify(value, wellFormed, pretty ? 2 : 0);

/**
 * A JSON record, written whole (`jsonText`, and a newline).
 * @param {string} path
 * @param {unknown} value
 * @param {{ pretty?: boolean }} [opts]
 */
export const writeJson = (path, value, { pretty = false } = {}) =>
  writeAtomic(path, `${jsonText(value, pretty)}\n`);

/**
 * The UTF-16 byte order a JSON file was saved in, or null. A BOM says so; without one, a JSON
 * text starts with an ASCII character, so a zero byte beside it marks UTF-16.
 * @param {Buffer} b
 * @returns {'LE' | 'BE' | null}
 */
function utf16Of(b) {
  if (b.length < 2) return null;
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] !== 0 && b[1] === 0)) return 'LE';
  if ((b[0] === 0xfe && b[1] === 0xff) || (b[0] === 0 && b[1] !== 0)) return 'BE';
  return null;
}

/**
 * A JSON file's value. Throws when the file is missing, does not parse, or is UTF-16.
 * @param {string} path
 * @returns {unknown}
 */
export function readJsonFile(path) {
  const b = readFileSync(path);
  const order = utf16Of(b);
  if (order) throw new Error(`${path} is UTF-16 ${order}; save it as UTF-8`);
  const text = b.toString('utf8');
  return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
}

/**
 * A JSON file's value, or `fallback` when it is missing, does not parse or is UTF-16. The value is
 * unchecked: the caller says what it holds.
 * @param {string} path
 * @param {unknown} [fallback]
 * @returns {unknown}
 */
export const readJson = (path, fallback = null) => {
  try {
    return readJsonFile(path);
  } catch {
    return fallback;
  }
};

/**
 * A file pxsig reads and writes back whole (a11y.json, review.json): its value, or `fallback` when
 * it is missing. Unlike `readJson`, a file that does not parse, is UTF-16 or holds something other
 * than a JSON object throws an error that names it: a caller that set one key on a fallback and
 * wrote it back would drop every other entry.
 * The error carries `status: 409`, so the server answers a conflict the person resolves. It names
 * the file relative to the workspace root (`app/.pxsig/a11y.json`), as a manifest's errors do, so
 * one project's is told from another's; a file outside the workspace by its folder's name and its
 * own (`.pxsig/a11y.json`). Never by an absolute path: the server sends it to the dashboard, and
 * that would name the user.
 * @param {string} path
 * @param {unknown} fallback
 * @param {string} root the workspace root, the file is named from
 * @param {(value: Record<string, unknown>) => string} [wrong] what else is wrong with the object
 *   (a key whose value is of the wrong type), refused the same way; '' for nothing
 * @returns {unknown}
 */
export function readStoreJson(path, fallback, root, wrong = () => '') {
  if (!existsSync(path)) return fallback;
  /** @type {unknown} */
  let value;
  /** @type {string} */
  let why;
  try {
    value = readJsonFile(path);
    why =
      value && typeof value === 'object' && !Array.isArray(value)
        ? wrong(/** @type {Record<string, unknown>} */ (value))
        : 'not a JSON object';
  } catch (err) {
    const message = /** @type {Error} */ (err).message;
    // readJsonFile's UTF-16 message starts with the path.
    why = message.startsWith(`${path} `) ? `it ${message.slice(path.length + 1)}` : message;
  }
  if (!why) return value;
  const name = insidePath(root, path) ?? `${basename(dirname(path))}/${basename(path)}`;
  throw Object.assign(
    new Error(
      `cannot read ${name}: ${why.split(path).join(name)}; fix the file (a merge can leave conflict markers in it), then try again`
    ),
    { status: 409 }
  );
}

/**
 * A project's a11y.json, read as `readStoreJson` reads it: entry id → the rule ids accepted for it
 * (snapshot.mjs also takes `{ id }` objects in a list), or `fallback` when the file is missing.
 * @template {A11yBaseline | null} T
 * @param {{ store: { a11y: string }, workspaceRoot: string }} P
 * @param {T} fallback
 * @returns {A11yBaseline | (T extends null ? null : never)}
 */
export const readA11yBaseline = (P, fallback) =>
  /** @type {A11yBaseline | (T extends null ? null : never)} */ (
    readStoreJson(P.store.a11y, fallback, P.workspaceRoot)
  );

/**
 * How long after a file last changed its stat may not tell that change from the next one. File
 * times move in ticks (about 16 ms on Windows, whose clock sets them; 1 s on HFS+; 2 s on FAT), so
 * two writes in place in one tick that leave the size alike leave size, mtime, ctime and inode alike.
 */
const SETTLE_NS = 2_000_000_000n;

/**
 * A key for a value read from a file and kept: it changes with any later write. Null when the file
 * changed within SETTLE_NS of `now`, as a later write in the same tick could leave the same stat: a
 * value read then is not kept. A file whose times run ahead of this clock is never kept.
 * @param {import('node:fs').BigIntStats} st
 * @param {bigint} [now] nanoseconds since the epoch
 * @returns {string | null}
 */
export function keptKey(st, now = BigInt(Date.now()) * 1_000_000n) {
  const changed = st.mtimeNs > st.ctimeNs ? st.mtimeNs : st.ctimeNs;
  if (now - changed < SETTLE_NS) return null;
  return `${st.size}:${st.mtimeNs}:${st.ctimeNs}:${st.ino}`;
}

/**
 * What `read(path)` gave, kept in `map` until the file's size, mtime, ctime or inode changes
 * (`keptKey`), or `extra` does (what else the value depends on); undefined when the file does not
 * exist. A file changed in the last 2 s is read on every call. A read that throws keeps nothing,
 * and its error is passed on. The value is shared between callers: none may change it.
 * @template T
 * @param {Map<string, { key: string, value: T }>} map
 * @param {string} path
 * @param {(path: string) => T} read
 * @param {string} [extra]
 * @returns {T | undefined}
 */
export function keptRead(map, path, read, extra = '') {
  // bigint: an inode (an NTFS file id) can exceed 2^53, and times keep their nanoseconds.
  const st = statSync(path, { bigint: true, throwIfNoEntry: false });
  if (!st) return (map.delete(path), undefined);
  const stat = keptKey(st);
  const key = stat && `${stat}:${extra}`;
  const hit = map.get(path);
  if (key && hit?.key === key) return hit.value;
  map.delete(path);
  const value = read(path);
  if (key) map.set(path, { key, value });
  return value;
}

/** @type {Map<string, { key: string, value: unknown }>} */
const kept = new Map();

/**
 * `readJson` for a large file read often and changed seldom (a check report): the value is kept
 * (`keptRead`) and parsed again once the file changes. A missing file or one that does not parse
 * is `fallback`, and is not kept.
 * @param {string} path
 * @param {unknown} [fallback]
 * @returns {unknown}
 */
export function readJsonKept(path, fallback = null) {
  try {
    const value = keptRead(kept, path, readJsonFile);
    return value === undefined ? fallback : value;
  } catch {
    return fallback;
  }
}

/**
 * Does the file end mid-line (a write cut short)?
 * @param {number} fd
 */
function endsTorn(fd) {
  const { size } = fstatSync(fd);
  if (!size) return false;
  const b = Buffer.alloc(1);
  readSync(fd, b, 0, 1, size - 1);
  return b[0] !== 0x0a;
}

/**
 * Add one line to a log in one write; `line` is a string or a value to JSON-encode.
 * @param {string} path
 * @param {unknown} line
 */
export function appendLine(path, line) {
  mkdirSync(dirname(path), { recursive: true });
  const text = `${typeof line === 'string' ? line.replace(/\n+$/, '') : jsonText(line)}\n`;
  const fd = openSync(path, 'a+');
  try {
    const lead = endsTorn(fd) ? '\n' : '';
    if (process.env.NODE_ENV === 'test' && process.env.PXSIG_FAULT === 'mid-append') {
      writeSync(fd, `${lead}${text.slice(0, Math.ceil(text.length / 2))}`);
      process.exit(97);
    }
    writeSync(fd, `${lead}${text}`);
  } finally {
    closeSync(fd);
  }
}

/**
 * `{ lines, torn }`: the parsed lines, and `{ line, text }` for each one that is cut or broken.
 * @param {string} path
 * @returns {{ lines: unknown[], torn: TornLine[] }}
 */
export function readLines(path) {
  if (!existsSync(path)) return { lines: [], torn: [] };
  const raw = readFileSync(path, 'utf8');
  const parts = raw.split('\n');
  /** @type {unknown[]} */
  const lines = [];
  /** @type {TornLine[]} */
  const torn = [];
  parts.forEach((text, i) => {
    if (!text.trim()) return;
    const last = i === parts.length - 1; // no newline after it
    try {
      if (last) throw new Error('cut short');
      lines.push(JSON.parse(text));
    } catch {
      torn.push({ line: i + 1, text: text.length > 80 ? `${text.slice(0, 80)}…` : text });
    }
  });
  return { lines, torn };
}

/**
 * The last `n` lines of a text file, as `readFileSync(path, 'utf8').trim().split('\n').slice(-n)`
 * gives them, read backwards from the end in chunks until they are all in hand.
 * @param {string} path
 * @param {number} n
 * @param {number} [chunk] bytes read at a time
 * @returns {string[]}
 */
export function tailLines(path, n, chunk = 1 << 16) {
  const whole = () => readFileSync(path, 'utf8').trim().split('\n').slice(-n);
  if (n < 1) return whole();
  const fd = openSync(path, 'r');
  try {
    /** @type {Buffer[]} */
    const bufs = [];
    let pos = fstatSync(fd).size;
    let newlines = 0;
    while (pos > 0) {
      const len = Math.min(chunk, pos);
      pos -= len;
      const buf = Buffer.alloc(len);
      readSync(fd, buf, 0, len, pos);
      bufs.unshift(buf);
      for (let i = buf.indexOf(10); i !== -1; i = buf.indexOf(10, i + 1)) newlines++;
      // More lines than asked for, after any blank tail: the first one may be cut, the rest are whole.
      if (pos > 0 && newlines > n) {
        const parts = Buffer.concat(bufs).toString('utf8').trimEnd().split('\n');
        if (parts.length > n) return parts.slice(-n);
      }
    }
    // The whole file is in hand.
    return Buffer.concat(bufs).toString('utf8').trim().split('\n').slice(-n);
  } finally {
    closeSync(fd);
  }
}

/**
 * Rewrite a log with only its complete lines (what `doctor --repair --only log-torn` does).
 * @param {string} path
 * @returns {number} how many lines were dropped
 */
export function dropTorn(path) {
  const { torn } = readLines(path);
  if (!torn.length) return 0;
  const cut = new Set(torn.map((t) => t.line));
  // The complete lines keep their exact bytes.
  const keep = readFileSync(path, 'utf8')
    .split('\n')
    .filter((text, i) => text.trim() && !cut.has(i + 1));
  writeAtomic(path, keep.map((t) => `${t}\n`).join(''));
  return torn.length;
}
