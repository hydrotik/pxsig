/**
 * json-read.test.mjs — the one JSON reader (lib/files.mjs): a UTF-8 byte order mark (what Windows
 * Notepad writes) is skipped, a UTF-16 file is refused with its encoding named, and the workspace
 * reader turns each failure into a SetupError. `readStoreJson`, for a file read and written back
 * whole, refuses with status 409 what does not parse, is UTF-16 or is not a JSON object.
 * `readJsonKept` gives the value it kept until the file is written again, and keeps nothing from a
 * file changed too recently for its stat to show the next write (`keptKey`).
 */
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  keptKey,
  readJson,
  readJsonFile,
  readJsonKept,
  readStoreJson,
  writeJson,
} from '../src/lib/files.mjs';
import { readJsonFile as readSetupJson, SetupError } from '../src/lib/workspace/core.mjs';
import { tempDir } from './fixture.mjs';

const VALUE = { version: 1, projects: { app: '.' } };
const TEXT = JSON.stringify(VALUE);
/** A workspace root the files below are outside of, as a store configured elsewhere can be. */
const root = tempDir('json-read-ws');

/**
 * @param {import('node:test').TestContext} t
 * @param {string | Buffer} body
 */
function file(t, body) {
  const p = join(tempDir('json-read', t), 'pxsig.workspace.json');
  writeFileSync(p, body);
  return p;
}

test('plain UTF-8 and UTF-8 with a BOM read the same value', (t) => {
  assert.deepEqual(readJsonFile(file(t, TEXT)), VALUE);
  const bom = file(t, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(TEXT)]));
  assert.deepEqual(readJsonFile(bom), VALUE);
  assert.deepEqual(readJson(bom, 'fallback'), VALUE);
  assert.deepEqual(readSetupJson(bom), VALUE);
});

test('a UTF-16 file is refused with its encoding named, with or without a BOM', (t) => {
  const le = Buffer.from(`﻿${TEXT}`, 'utf16le');
  const be = Buffer.from(le).swap16();
  const cases = /** @type {const} */ ([
    [le, 'LE'],
    [be, 'BE'],
    [Buffer.from(TEXT, 'utf16le'), 'LE'],
    [Buffer.from(Buffer.from(TEXT, 'utf16le')).swap16(), 'BE'],
  ]);
  for (const [body, order] of cases) {
    const p = file(t, body);
    assert.throws(() => readJsonFile(p), { message: `${p} is UTF-16 ${order}; save it as UTF-8` });
    assert.equal(readJson(p, 'fallback'), 'fallback');
    assert.throws(
      () => readSetupJson(p),
      // The workspace reader names the file by its name here (outside the current folder).
      (e) =>
        e instanceof SetupError &&
        e.message === `pxsig.workspace.json is UTF-16 ${order}; save it as UTF-8`
    );
  }
});

test('a missing or broken file throws, or gives the fallback (null by default)', (t) => {
  const missing = join(tempDir('json-read', t), 'none.json');
  const broken = file(t, '{ "version": ');
  assert.throws(() => readJsonFile(missing), { code: 'ENOENT' });
  assert.throws(() => readJsonFile(broken), SyntaxError);
  assert.equal(readJson(missing), null);
  assert.deepEqual(readJson(broken, { rows: [] }), { rows: [] });
  assert.throws(
    () => readSetupJson(broken),
    (e) =>
      e instanceof SetupError && e.message.startsWith('pxsig.workspace.json is not valid JSON: ')
  );
});

test('a store file read back whole: the fallback only when missing, else an object or 409', (t) => {
  const missing = join(tempDir('json-read', t), 'none.json');
  assert.equal(readStoreJson(missing, 'fallback', root), 'fallback');
  assert.deepEqual(readStoreJson(file(t, TEXT), {}, root), VALUE);
  /** @param {string | Buffer} body @param {string} why */
  const refused = (body, why) => {
    const p = file(t, body);
    assert.throws(
      () => readStoreJson(p, {}, root),
      (e) => {
        assert.equal(/** @type {{ status?: number }} */ (e).status, 409);
        assert.equal(
          /** @type {Error} */ (e).message,
          // Outside the workspace: the folder's name and the file's, never the path.
          `cannot read ${basename(dirname(p))}/pxsig.workspace.json: ${why}; fix the file (a merge can leave conflict markers in it), then try again`
        );
        return true;
      }
    );
  };
  for (const body of ['[]', 'null', '3']) refused(body, 'not a JSON object');
  refused(Buffer.from(TEXT, 'utf16le'), 'it is UTF-16 LE; save it as UTF-8');
  refused('', 'Unexpected end of JSON input');
});

test(
  'a store file it may not open: the error names its folder and itself, never its path',
  {
    skip:
      process.platform === 'win32' || process.getuid?.() === 0
        ? 'chmod does not stop this reader'
        : false,
  },
  (t) => {
    const p = file(t, TEXT);
    chmodSync(p, 0o000);
    assert.throws(
      () => readStoreJson(p, {}, root),
      (e) => {
        const { message } = /** @type {Error} */ (e);
        const name = `${basename(dirname(p))}/pxsig.workspace.json`;
        assert.ok(message.startsWith(`cannot read ${name}: EACCES: `), message);
        assert.ok(message.includes(`'${name}'`), message);
        assert.ok(!message.includes(p), message);
        return true;
      }
    );
  }
);

test('readJsonKept keeps a value until the file is written again', (t) => {
  const p = join(tempDir('json-read', t), 'check.json');
  assert.equal(readJsonKept(p), null, 'missing: the fallback');
  writeJson(p, { rows: [1] });
  const fresh = readJsonKept(p);
  assert.deepEqual(fresh, { rows: [1] });
  assert.notEqual(readJsonKept(p), fresh, 'just written: parsed again');
  // The clock 3 s on: the file has settled.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3000 });
  const first = readJsonKept(p);
  assert.equal(readJsonKept(p), first, 'unchanged: the same value, not parsed again');
  t.mock.timers.reset();
  writeJson(p, { rows: [2] });
  assert.deepEqual(readJsonKept(p), { rows: [2] }, 'written again: read again');
  writeFileSync(p, '{"rows": [');
  assert.deepEqual(readJsonKept(p, { rows: [] }), { rows: [] }, 'broken: the fallback');
  rmSync(p);
  assert.equal(readJsonKept(p), null, 'removed: the fallback');
});

test('keptKey: no key for a file changed within 2 s, as the next write in its tick can leave the same stat', () => {
  const s = 1_000_000_000n;
  // Two writes of the same size in place within one tick of a coarse clock (Windows's is about 16 ms):
  // size, mtime, ctime and inode alike.
  const st = /** @type {import('node:fs').BigIntStats} */ (
    /** @type {unknown} */ ({ size: 120n, mtimeNs: 100n * s, ctimeNs: 100n * s, ino: 7n })
  );
  assert.equal(keptKey(st, 100n * s), null, 'read in the same tick');
  assert.equal(keptKey(st, 101n * s), null, '1 s on');
  assert.equal(keptKey(st, 102n * s), '120:100000000000:100000000000:7', 'settled: a key');
  const touched = { ...st, ctimeNs: 101n * s };
  assert.equal(keptKey(touched, 102n * s), null, 'a newer ctime counts (an mtime set back)');
  assert.equal(keptKey(st, 99n * s), null, 'times ahead of the clock: no key');
});

test('a store file in the workspace is named from its root, one outside it by its folder', (t) => {
  const ws = tempDir('json-read-named', t);
  const p = join(ws, 'app', '.pxsig', 'a11y.json');
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, '[]');
  const tail =
    'not a JSON object; fix the file (a merge can leave conflict markers in it), then try again';
  assert.throws(() => readStoreJson(p, {}, ws), {
    message: `cannot read app/.pxsig/a11y.json: ${tail}`,
  });
  // A store outside the workspace (store.dir may be `../…` or absolute): its folder and itself.
  assert.throws(() => readStoreJson(p, {}, join(ws, 'other')), {
    message: `cannot read .pxsig/a11y.json: ${tail}`,
  });
});

test('writeJson writes a lone surrogate as U+FFFD, not as an escape the engine refuses', (t) => {
  const p = join(tempDir('json-read', t), 'check.json');
  const error =
    'storybook-error: Storybook error page: lone \ud83d, pair \ud83d\ude00, lone \ude00';
  for (const pretty of [false, true]) {
    writeJson(p, { rows: [{ id: 'a--b', error, tags: ['\udbff'] }] }, { pretty });
    const text = readFileSync(p, 'utf8');
    assert.doesNotMatch(text, /\\u[dD][89a-fA-F]/, 'no surrogate escape in the file');
    assert.deepEqual(JSON.parse(text).rows[0], {
      id: 'a--b',
      error: 'storybook-error: Storybook error page: lone \ufffd, pair 😀, lone \ufffd',
      tags: ['\ufffd'],
    });
  }
});
