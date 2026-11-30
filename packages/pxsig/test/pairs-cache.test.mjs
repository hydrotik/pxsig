/**
 * pairs-cache.test.mjs — lib/pairs-cache.mjs: the integrity pair check's answers, kept by each
 * `.psig` file's sha256. A hit asks the engine nothing; a changed record or image is read again;
 * swapped files keep their own answers; a cache that is not well formed is ignored as a whole.
 * The stat prefilter: an unchanged file is not read again; any change to its size, mtime or ctime
 * reads and hashes it again.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { cachedPairsOf, readPairsCache } from '../src/lib/pairs-cache.mjs';
import { pairsOf } from '../src/lib/pairs.mjs';
import { CHECKER, hasRust, rustBin } from './fixture.mjs';
import { DOT, FAR, f0, store } from './record-repair-helpers.mjs';

const skip = !hasRust && 'needs the Rust build';

/** The fixture with one matched and one mismatched entry, and a counting engine call. */
function setup(/** @type {import('node:test').TestContext} */ t) {
  const s = store(t, { [f0('ok')]: { record: CHECKER }, [f0('changed')]: { record: FAR } });
  const manifest = s.P.manifestPath();
  /** @type {(string[] | 'all')[]} */
  const calls = [];
  /** @type {typeof pairsOf} */
  const pairs = (bin, m, root, o = {}) => {
    calls.push(
      o.plan ? JSON.parse(readFileSync(o.plan, 'utf8')).map((/** @type {any} */ x) => x.id) : 'all'
    );
    return pairsOf(bin, m, root, o);
  };
  /** The `.psig` files read, by the prefilter's `readFile`. */
  /** @type {string[]} */
  const reads = [];
  /** @type {typeof readFileSync} */
  const readFile = /** @type {any} */ (
    (/** @type {string} */ p, /** @type {any} */ o) =>
      (reads.push(p), readFileSync(p, o))
  );
  // No racy window by default: a file written a moment ago may keep its stat (the clock's tick
  // can be coarser than the file system's).
  const run = (/** @type {number | undefined} */ racyMs = -60_000) =>
    cachedPairsOf(rustBin, manifest, s.P.workspaceRoot, s.P.store.cache, {
      pairs,
      readFile,
      racyMs,
    });
  /** `{ id: match }` of a result. */
  const matches = (/** @type {ReturnType<typeof pairsOf>} */ r) =>
    Object.fromEntries((r.rows ?? []).filter((x) => x.id in want).map((x) => [x.id, x.match]));
  const want = { [f0('ok')]: true, [f0('changed')]: false };
  const cacheFile = join(s.P.store.cache, 'pairs.manifest.json');
  /** Repack an entry's `.psig` from a record render and an image. */
  const repack = (
    /** @type {string} */ id,
    /** @type {Buffer} */ record,
    /** @type {Buffer} */ image
  ) => {
    const tmp = join(s.f.repo, '.tmp');
    writeFileSync(join(tmp, 'r.png'), record);
    writeFileSync(join(tmp, 'i.png'), image);
    const rec = join(tmp, 'r.pxsig.json');
    for (const args of [
      ['capture', join(tmp, 'r.png'), '--out', rec, '--grid', '16'],
      [
        'pack',
        rec,
        '--out',
        s.f.sig(id),
        '--image',
        join(tmp, 'i.png'),
        '--entry',
        JSON.stringify({ id }),
      ],
    ]) {
      const r = spawnSync(rustBin, args, { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
    }
  };
  return { s, run, calls, reads, matches, want, cacheFile, repack };
}

test('a second check asks the engine nothing and answers the same', { skip }, (t) => {
  const { run, calls, matches, want } = setup(t);
  const cold = run();
  assert.deepEqual(matches(cold), want);
  assert.equal(calls.length, 1);
  const warm = run();
  assert.deepEqual(matches(warm), want);
  assert.equal(calls.length, 1, 'no engine call on a full hit');
  assert.deepEqual(
    warm.rows,
    (cold.rows ?? []).map((r) => ({
      id: r.id,
      file: r.file,
      record: r.record,
      image: r.image,
      grid: r.grid,
      match: r.match,
    }))
  );
});

test('a changed record is read again, and its new answer is the engine’s', { skip }, (t) => {
  const { run, calls, matches, want, repack } = setup(t);
  run();
  // The matched entry gets another render's record: now a mismatch.
  repack(f0('ok'), DOT, CHECKER);
  const r = run();
  assert.deepEqual(calls.at(-1), [f0('ok')]);
  assert.deepEqual(matches(r), { ...want, [f0('ok')]: false });
});

test('a changed image is read again', { skip }, (t) => {
  const { run, calls, matches, want, repack } = setup(t);
  run();
  // The mismatched entry gets its record's own render as its image: now a match.
  repack(f0('changed'), FAR, FAR);
  const r = run();
  assert.deepEqual(calls.at(-1), [f0('changed')]);
  assert.deepEqual(matches(r), { ...want, [f0('changed')]: true });
});

test('swapped files keep their own answers (the key is the bytes, not the id)', { skip }, (t) => {
  const { s, run, calls, matches } = setup(t);
  run();
  const a = s.f.sig(f0('ok'));
  const b = s.f.sig(f0('changed'));
  renameSync(a, `${a}.x`);
  renameSync(b, a);
  renameSync(`${a}.x`, b);
  const r = run();
  assert.equal(calls.length, 1, 'both byte strings are known');
  assert.deepEqual(matches(r), { [f0('ok')]: false, [f0('changed')]: true });
});

test('a corrupt, forged-shape or other engine’s cache is ignored as a whole', { skip }, (t) => {
  const { run, calls, matches, want, cacheFile } = setup(t);
  run();
  const every = /** @type {string[]} */ (calls[0]).length;
  const good = JSON.parse(readFileSync(cacheFile, 'utf8'));
  const bad = [
    'not json',
    JSON.stringify({ ...good, version: 99 }),
    JSON.stringify({ ...good, engine: 'another' }),
    // An answer whose match does not follow from its record and image: every mismatch reads as one.
    JSON.stringify({
      ...good,
      answers: Object.fromEntries(
        Object.entries(good.answers).map(([k, v]) => [k, { ...v, match: true }])
      ),
    }),
    JSON.stringify({ ...good, answers: { 'not-a-sha': Object.values(good.answers)[0] } }),
  ];
  for (const text of bad) {
    writeFileSync(cacheFile, text);
    const n = calls.length;
    assert.deepEqual(matches(run()), want);
    assert.equal(calls.length, n + 1);
    assert.equal(
      /** @type {string[]} */ (calls.at(n)).length,
      every,
      'the engine reads every baseline'
    );
  }
  assert.equal(readPairsCache(join(cacheFile, 'missing'), good.engine).size, 0);
});

test('an unchanged file is not read again; one written just now is', { skip }, (t) => {
  const { s, run, reads } = setup(t);
  // A racy window wider than the fixture's age: no stat is kept, so every file is read each time.
  const HOUR = 3_600_000;
  run(HOUR);
  const every = reads.length;
  assert.ok(reads.includes(s.f.sig(f0('ok'))) && every >= 2);
  run(HOUR);
  assert.equal(reads.length, every * 2, 'files this young are hashed again');
  run();
  reads.length = 0;
  run();
  assert.deepEqual(reads, [], 'every stat is the one recorded: no file is read');
});

test('a change of size is hashed again, and its answer is the engine’s', { skip }, (t) => {
  const { s, run, calls, reads, matches, want, repack } = setup(t);
  run();
  const before = statSync(s.f.sig(f0('ok'))).size;
  repack(f0('ok'), DOT, CHECKER);
  assert.notEqual(statSync(s.f.sig(f0('ok'))).size, before, 'the fixture changes the size');
  reads.length = 0;
  const r = run();
  assert.deepEqual(reads, [s.f.sig(f0('ok'))]);
  assert.deepEqual(calls.at(-1), [f0('ok')]);
  assert.deepEqual(matches(r), { ...want, [f0('ok')]: false });
});

test('a same-size change is hashed again, with a new mtime or the old one', { skip }, (t) => {
  const { s, run, reads, cacheFile } = setup(t);
  const sig = s.f.sig(f0('ok'));
  run();
  // Keys are the manifest's `sig` paths (forward slashes, also on Windows).
  const key = Object.keys(JSON.parse(readFileSync(cacheFile, 'utf8')).files).find((k) =>
    sig.replaceAll('\\', '/').endsWith(k)
  );
  assert.ok(key, 'the cache keeps the file’s stat');
  const bytes = readFileSync(sig);
  const size = bytes.length;
  // A new mtime.
  bytes[size - 1] ^= 0xff;
  writeFileSync(sig, bytes);
  assert.equal(statSync(sig).size, size);
  reads.length = 0;
  run();
  assert.deepEqual(reads, [sig], 'new mtime');
  // `cp -p` or `touch -r`: the file's old size and mtime, to the nanosecond, as the cache recorded
  // them. Only the ctime, which no tool sets, still says the file was written.
  const c = JSON.parse(readFileSync(cacheFile, 'utf8'));
  const [, , ctime] = c.files[key].stat.split(':');
  bytes[size - 2] ^= 0xff;
  writeFileSync(sig, bytes);
  const now = statSync(sig, { bigint: true });
  c.files[key].stat = `${now.size}:${now.mtimeNs}:${ctime}:${now.ino}`;
  writeFileSync(cacheFile, JSON.stringify(c));
  reads.length = 0;
  run();
  assert.deepEqual(reads, [sig], 'old mtime kept, new ctime');
});
