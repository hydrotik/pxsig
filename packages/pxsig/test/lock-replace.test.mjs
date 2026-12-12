/**
 * lock-replace.test.mjs — src/lib/lock/replace.mjs opens a lock or claim file that Windows briefly
 * refuses while another taker renames over it or deletes it (EPERM, EBUSY, EACCES): `readRaw`'s
 * read and `createExclusive`'s fallback create (after a link EPERM) are tried again, and a refusal
 * that lasts is thrown. The refusals are injected into `node:fs`; no second process races for the
 * file.
 *
 *   node --test packages/pxsig/test/lock-replace.test.mjs
 */
import assert from 'node:assert/strict';
import fs, { readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { createExclusive, readRaw } from '../src/lib/lock/replace.mjs';
import { tempDir } from './fixture.mjs';

/**
 * Run `fn` with the first `times` calls of each fs function in `refuse` that name `path` refused
 * with its `errno`. `refused` counts the refusals per function.
 * @template T
 * @param {string} path
 * @param {Record<string, [errno: string, times: number]>} refuse
 * @param {() => T} fn
 * @returns {{ value: T, refused: Record<string, number> }}
 */
function refusing(path, refuse, fn) {
  const f = /** @type {Record<string, any>} */ (/** @type {unknown} */ (fs));
  /** @type {Record<string, any>} */
  const real = {};
  /** @type {Record<string, number>} */
  const refused = {};
  for (const [name, [errno, times]] of Object.entries(refuse)) {
    real[name] = f[name];
    refused[name] = 0;
    f[name] = (/** @type {any[]} */ ...args) => {
      if (args.includes(path) && refused[name] < times) {
        refused[name]++;
        throw Object.assign(new Error(`${errno}: operation not permitted, open '${path}'`), {
          code: errno,
        });
      }
      return real[name](...args);
    };
  }
  syncBuiltinESMExports();
  try {
    return { value: fn(), refused };
  } finally {
    Object.assign(f, real);
    syncBuiltinESMExports();
  }
}

/** @param {() => unknown} fn @returns {unknown} the value, or the code `fn` threw */
const codeOf = (fn) => {
  try {
    return fn();
  } catch (e) {
    return /** @type {NodeJS.ErrnoException} */ (e).code;
  }
};

test('a read Windows refuses for a moment (EPERM, EBUSY, EACCES) is tried again', () => {
  const p = join(tempDir('lock-replace'), '.lock');
  writeFileSync(p, 'body\n');
  for (const errno of ['EPERM', 'EBUSY', 'EACCES']) {
    const { value, refused } = refusing(p, { readFileSync: [errno, 2] }, () => readRaw(p));
    assert.equal(value, 'body\n', errno);
    assert.equal(refused.readFileSync, 2, errno);
  }
});

test('a read refusal that lasts is thrown after five reads, not taken for a missing file', () => {
  const p = join(tempDir('lock-replace'), '.lock');
  writeFileSync(p, 'body\n');
  assert.equal(refusing(p, { readFileSync: ['EPERM', 4] }, () => readRaw(p)).value, 'body\n');
  const lasting = refusing(p, { readFileSync: ['EPERM', Infinity] }, () =>
    codeOf(() => readRaw(p))
  );
  assert.deepEqual(lasting, { value: 'EPERM', refused: { readFileSync: 5 } });
});

test('any other read error is thrown at once, and a missing file is null', () => {
  const p = join(tempDir('lock-replace'), '.lock');
  writeFileSync(p, 'body\n');
  const { refused } = refusing(p, { readFileSync: ['EISDIR', 1] }, () =>
    assert.throws(() => readRaw(p), /EISDIR/)
  );
  assert.equal(refused.readFileSync, 1);
  assert.equal(readRaw(join(tempDir('lock-replace'), 'none')), null);
});

test('after a link EPERM, a create Windows refuses for a moment is tried again', () => {
  for (const errno of ['EPERM', 'EBUSY', 'EACCES']) {
    const p = join(tempDir('lock-replace'), '.lock.claim-x');
    const { value, refused } = refusing(
      p,
      { linkSync: ['EPERM', Infinity], openSync: [errno, 2] },
      () => createExclusive(p, 'claim\n')
    );
    assert.equal(value, true, errno);
    assert.deepEqual(refused, { linkSync: 1, openSync: 2 }, errno);
    assert.equal(readFileSync(p, 'utf8'), 'claim\n', errno);
  }
});

test('after a link EPERM, a create refusal that lasts is thrown after five tries; an existing name is false', () => {
  const p = join(tempDir('lock-replace'), '.lock.claim-x');
  const lasting = refusing(
    p,
    { linkSync: ['EPERM', Infinity], openSync: ['EPERM', Infinity] },
    () => codeOf(() => createExclusive(p, 'claim\n'))
  );
  assert.deepEqual(lasting, { value: 'EPERM', refused: { linkSync: 1, openSync: 5 } });
  writeFileSync(p, 'theirs\n');
  const taken = refusing(p, { linkSync: ['EPERM', Infinity] }, () => createExclusive(p, 'claim\n'));
  assert.equal(taken.value, false);
  assert.equal(readFileSync(p, 'utf8'), 'theirs\n');
});
