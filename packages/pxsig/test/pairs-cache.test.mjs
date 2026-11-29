/**
 * pairs-cache.test.mjs — lib/pairs-cache.mjs: the integrity pair check's answers, kept by each
 * `.psig` file's sha256. A hit asks the engine nothing; a changed record or image is read again;
 * swapped files keep their own answers; a cache that is not well formed is ignored as a whole.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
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
  const run = () => cachedPairsOf(rustBin, manifest, s.P.workspaceRoot, s.P.store.cache, { pairs });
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
  return { s, run, calls, matches, want, cacheFile, repack };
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
