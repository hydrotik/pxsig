/**
 * pairs-cache.mjs — `pairsOf` (lib/pairs.mjs) over a manifest's `.psig` baselines, remembering each
 * answer by the sha256 of the whole `.psig` file, so `pxsig doctor` and `check` hand the engine only
 * the baselines whose bytes it has not read before.
 *
 * A pair's answer is a function of the file's bytes alone (record and image are both inside it), so
 * the key is those bytes' sha256, never a path, size or time: a changed or swapped record or image
 * is a new key, and the engine reads it. The key is the `file` sha256 the engine reports for what
 * it read, so an answer is never stored under bytes the engine did not see. Engine errors are never
 * stored. The cache is a file in the store's git-ignored `cache/` folder, one per manifest; it is
 * read only when its version and engine (pxsig's version and the engine binary's size and time)
 * are this run's and every answer in it is well formed, else it is ignored as a whole and the
 * engine reads every baseline.
 *
 * Re-hashing every `.psig` on each run is most of what a warm doctor pays, so the cache also keeps,
 * per baseline path, the file's stat (size, mtime, ctime and inode, to the nanosecond) and the
 * sha256 its bytes hashed to. When a file's stat is the one recorded, that sha256 is reused without
 * reading the file. This prefilter only decides which sha256 to look the answer up by: the answer is
 * still keyed by the content's sha256, and a file whose stat changed in any way is read and hashed
 * again. What it trusts is that the bytes did not change while every one of those four stayed the
 * same. `cp -p`, `touch -r`, `git checkout` and an editor all leave a new ctime (no tool can set
 * ctime; only a write or metadata change sets it, to now), so a same-size edit that keeps the mtime
 * is still re-hashed. A stat is recorded only once the file is older than RACY_MS, as git does
 * for its index, so a write in the same clock tick as the hash cannot keep the old stat. What is
 * left is someone who can set the system clock or rewrite the disk under the file system, or who
 * edits this cache file: each of those can already change the baselines or the cached answers
 * themselves, so the prefilter adds no way to hide a mismatch that the cache did not have.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { writeAtomic } from './files.mjs';
import { pairsOf } from './pairs.mjs';
import { PXSIG_VERSION } from './workspace/versions.mjs';
/** @import { PairRow } from './pairs.mjs' */

const VERSION = 2;
const SHA = /^[0-9a-f]{64}$/;
const STAT = /^\d+:\d+:\d+:\d+$/;
/** A file changed this recently (ms) is hashed again next time: its stat may not show a write yet. */
const RACY_MS = 2000;

/** @typedef {{ record: string, image: string | null, grid: number, match: boolean | null }} Answer */
/** @typedef {{ stat: string, sha: string }} Seen  a baseline path's stat when its bytes hashed to `sha` */
/** @typedef {{ answers: Map<string, Answer>, files: Map<string, Seen> }} Cache */

/** @param {string} rustBin */
const engineKey = (rustBin) => {
  const s = statSync(rustBin);
  return `${PXSIG_VERSION}|${s.size}|${s.mtimeMs}`;
};

/**
 * One cached answer, or null when it is not one: the shape the engine writes, and `match` saying
 * what `record` and `image` say.
 * @param {unknown} v
 * @returns {Answer | null}
 */
function answer(v) {
  const a = /** @type {Record<string, unknown> | null} */ (v && typeof v === 'object' ? v : null);
  if (!a || typeof a.record !== 'string' || !SHA.test(a.record)) return null;
  if (a.image !== null && (typeof a.image !== 'string' || !SHA.test(a.image))) return null;
  if (typeof a.grid !== 'number' || !Number.isInteger(a.grid)) return null;
  const match = a.image === null ? null : a.image === a.record;
  if (a.match !== match) return null;
  return { record: a.record, image: a.image, grid: a.grid, match };
}

/**
 * The cache's answers by file sha256 and its stats by baseline path; both empty when it is missing,
 * another version or engine's, or holds anything that is not an answer or a stat.
 * @param {string} file
 * @param {string} engine
 * @returns {Cache}
 */
function readCache(file, engine) {
  /** @type {() => Cache} */
  const none = () => ({ answers: new Map(), files: new Map() });
  /** @type {{ version?: unknown, engine?: unknown, answers?: unknown, files?: unknown } | null} */
  let c;
  try {
    c = /** @type {typeof c} */ (JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return none();
  }
  if (!c || typeof c !== 'object' || c.version !== VERSION || c.engine !== engine) return none();
  if (!c.answers || typeof c.answers !== 'object') return none();
  if (!c.files || typeof c.files !== 'object') return none();
  const out = none();
  for (const [sha, v] of Object.entries(/** @type {Record<string, unknown>} */ (c.answers))) {
    const a = answer(v);
    if (!SHA.test(sha) || !a) return none();
    out.answers.set(sha, a);
  }
  for (const [sig, v] of Object.entries(/** @type {Record<string, unknown>} */ (c.files))) {
    const f = /** @type {Record<string, unknown> | null} */ (v && typeof v === 'object' ? v : null);
    if (!f || typeof f.stat !== 'string' || !STAT.test(f.stat)) return none();
    if (typeof f.sha !== 'string' || !SHA.test(f.sha)) return none();
    out.files.set(sig, { stat: f.stat, sha: f.sha });
  }
  return out;
}

/**
 * The cache's answers by file sha256, or an empty map when it is missing, another version or
 * engine's, or holds anything that is not an answer.
 * @param {string} file
 * @param {string} engine
 * @returns {Map<string, Answer>}
 */
export const readPairsCache = (file, engine) => readCache(file, engine).answers;

/**
 * A file's stat as the prefilter compares it, or null when it cannot be read.
 * @param {string} path
 */
function statKey(path) {
  try {
    const s = statSync(path, { bigint: true });
    return {
      key: `${s.size}:${s.mtimeNs}:${s.ctimeNs}:${s.ino}`,
      newest: s.mtimeNs > s.ctimeNs ? s.mtimeNs : s.ctimeNs,
    };
  } catch {
    return null;
  }
}

/**
 * The manifest's `.psig` baselines on disk, as the engine picks them (`pairs --manifest`), with
 * each file's sha256 (reused from `seen` when its stat is the one recorded there, else read) and
 * the stats to keep; null when the manifest cannot be read (the engine then says why).
 * @param {string} manifest
 * @param {string} root
 * @param {Map<string, Seen>} seen
 * @param {typeof readFileSync} read
 * @param {number} racyMs
 */
function baselines(manifest, root, seen, read, racyMs) {
  /** @type {{ stories?: unknown } | null} */
  let m;
  try {
    m = /** @type {typeof m} */ (JSON.parse(readFileSync(manifest, 'utf8')));
  } catch {
    return null;
  }
  /** @type {{ id: string, sig: string, sha: string }[]} */
  const out = [];
  /** @type {Map<string, Seen>} */
  const files = new Map();
  const racy = BigInt(Date.now() - racyMs) * 1_000_000n;
  const stories = /** @type {{ id?: unknown, sig?: unknown }[]} */ (
    Array.isArray(m?.stories) ? m.stories : []
  );
  for (const e of stories) {
    const { id, sig } = e ?? {};
    if (typeof id !== 'string' || typeof sig !== 'string' || !/\.psig$/i.test(sig)) continue;
    const path = join(root, sig);
    const st = statKey(path);
    // No file (an entry not yet approved): nothing to read, as before.
    if (!st) continue;
    const was = seen.get(sig);
    if (was && was.stat === st.key) {
      out.push({ id, sig, sha: was.sha });
      files.set(sig, was);
      continue;
    }
    let bytes;
    try {
      bytes = read(path);
    } catch {
      continue;
    }
    const sha = createHash('sha256').update(bytes).digest('hex');
    out.push({ id, sig, sha });
    // The stat taken before the read: a write during or after it gives the file another stat.
    if (st.newest < racy) files.set(sig, { stat: st.key, sha });
  }
  return { list: out, files };
}

/**
 * `pairsOf(rustBin, manifest, root)`, with the answers for bytes already read taken from the cache
 * in `cacheDir`. Without a cache folder, or when the manifest cannot be read, it is `pairsOf`.
 * @param {string} rustBin
 * @param {string} manifest
 * @param {string} root
 * @param {string | null | undefined} cacheDir
 * @param {{ pairs?: typeof pairsOf, readFile?: typeof readFileSync, racyMs?: number }} [o]
 *   `pairs`: the engine call; `readFile`: how a baseline's bytes are read (tests count both);
 *   `racyMs`: how old a file must be for its stat to be kept (RACY_MS)
 * @returns {ReturnType<typeof pairsOf>}
 */
export function cachedPairsOf(
  rustBin,
  manifest,
  root,
  cacheDir,
  { pairs = pairsOf, readFile = readFileSync, racyMs = RACY_MS } = {}
) {
  if (!cacheDir || !existsSync(rustBin)) return pairs(rustBin, manifest, root);
  const engine = engineKey(rustBin);
  const file = join(cacheDir, `pairs.${basename(manifest)}`);
  const { answers: known, files: seen } = readCache(file, engine);
  const scan = baselines(manifest, root, seen, readFile, racyMs);
  if (!scan) return pairs(rustBin, manifest, root);
  const { list, files } = scan;
  const misses = list.filter((x) => !known.has(x.sha));
  /** @type {Map<string, PairRow>} */
  const read = new Map();
  if (misses.length) {
    const plan = join(cacheDir, `pairs-plan.${process.pid}.json`);
    let got;
    try {
      writeAtomic(plan, JSON.stringify(misses.map(({ id, sig }) => ({ id, sig }))));
      got = pairs(rustBin, manifest, root, { plan });
    } catch {
      // A cache folder that cannot be written: read every baseline, as without a cache.
      return pairs(rustBin, manifest, root);
    } finally {
      rmSync(plan, { force: true });
    }
    if (!got.rows) return got;
    for (const r of got.rows) read.set(r.id, r);
  }
  /** @type {PairRow[]} */
  const rows = [];
  /** @type {Record<string, Answer>} */
  const answers = {};
  for (const x of list) {
    const hit = known.get(x.sha);
    if (hit) {
      rows.push({ id: x.id, file: x.sha, ...hit });
      answers[x.sha] = hit;
      continue;
    }
    const r = read.get(x.id);
    if (!r) continue;
    rows.push(r);
    // Stored under the bytes the engine read, and only a well-formed answer.
    const sha = !r.error && typeof r.file === 'string' && SHA.test(r.file) ? r.file : null;
    const a = sha ? answer(r) : null;
    if (sha && a) answers[sha] = a;
  }
  const filesChanged =
    files.size !== seen.size || [...files].some(([sig, f]) => seen.get(sig) !== f);
  if (misses.length || filesChanged || Object.keys(answers).length !== known.size)
    try {
      const kept = Object.fromEntries(files);
      writeAtomic(file, JSON.stringify({ version: VERSION, engine, answers, files: kept }));
    } catch {
      // A cache that cannot be written is only slower next time.
    }
  return { rows };
}
