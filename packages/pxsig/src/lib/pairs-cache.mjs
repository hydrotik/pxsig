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
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { writeAtomic } from './files.mjs';
import { pairsOf } from './pairs.mjs';
import { PXSIG_VERSION } from './workspace/versions.mjs';
/** @import { PairRow } from './pairs.mjs' */

const VERSION = 1;
const SHA = /^[0-9a-f]{64}$/;

/** @typedef {{ record: string, image: string | null, grid: number, match: boolean | null }} Answer */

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
 * The cache's answers by file sha256, or an empty map when it is missing, another version or
 * engine's, or holds anything that is not an answer.
 * @param {string} file
 * @param {string} engine
 * @returns {Map<string, Answer>}
 */
export function readPairsCache(file, engine) {
  /** @type {Map<string, Answer>} */
  const out = new Map();
  /** @type {{ version?: unknown, engine?: unknown, answers?: unknown } | null} */
  let c;
  try {
    c = /** @type {typeof c} */ (JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return out;
  }
  if (!c || typeof c !== 'object' || c.version !== VERSION || c.engine !== engine) return out;
  if (!c.answers || typeof c.answers !== 'object') return out;
  for (const [sha, v] of Object.entries(/** @type {Record<string, unknown>} */ (c.answers))) {
    const a = answer(v);
    if (!SHA.test(sha) || !a) return new Map();
    out.set(sha, a);
  }
  return out;
}

/**
 * The manifest's `.psig` baselines on disk, as the engine picks them (`pairs --manifest`), with
 * each file's sha256; null when the manifest cannot be read (the engine then says why).
 * @param {string} manifest
 * @param {string} root
 */
function baselines(manifest, root) {
  /** @type {{ stories?: unknown } | null} */
  let m;
  try {
    m = /** @type {typeof m} */ (JSON.parse(readFileSync(manifest, 'utf8')));
  } catch {
    return null;
  }
  /** @type {{ id: string, sig: string, sha: string }[]} */
  const out = [];
  const stories = /** @type {{ id?: unknown, sig?: unknown }[]} */ (
    Array.isArray(m?.stories) ? m.stories : []
  );
  for (const e of stories) {
    const { id, sig } = e ?? {};
    if (typeof id !== 'string' || typeof sig !== 'string' || !/\.psig$/i.test(sig)) continue;
    let bytes;
    try {
      bytes = readFileSync(join(root, sig));
    } catch {
      continue;
    }
    out.push({ id, sig, sha: createHash('sha256').update(bytes).digest('hex') });
  }
  return out;
}

/**
 * `pairsOf(rustBin, manifest, root)`, with the answers for bytes already read taken from the cache
 * in `cacheDir`. Without a cache folder, or when the manifest cannot be read, it is `pairsOf`.
 * @param {string} rustBin
 * @param {string} manifest
 * @param {string} root
 * @param {string | null | undefined} cacheDir
 * @param {{ pairs?: typeof pairsOf }} [o]  `pairs`: the engine call (tests count it)
 * @returns {ReturnType<typeof pairsOf>}
 */
export function cachedPairsOf(rustBin, manifest, root, cacheDir, { pairs = pairsOf } = {}) {
  if (!cacheDir || !existsSync(rustBin)) return pairs(rustBin, manifest, root);
  const list = baselines(manifest, root);
  if (!list) return pairs(rustBin, manifest, root);
  const engine = engineKey(rustBin);
  const file = join(cacheDir, `pairs.${basename(manifest)}`);
  const known = readPairsCache(file, engine);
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
  if (misses.length || Object.keys(answers).length !== known.size)
    try {
      writeAtomic(file, JSON.stringify({ version: VERSION, engine, answers }));
    } catch {
      // A cache that cannot be written is only slower next time.
    }
  return { rows };
}
