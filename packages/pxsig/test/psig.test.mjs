/**
 * psig.test.mjs — the `.psig` container across the two languages: the Rust engine writes a baseline
 * with every section and header key, and `lib/psig.mjs` reads the same header and section table,
 * byte for byte (docs/spec.md section 5). Needs the Rust binary; skipped without it.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { hasImage, readHeader, readImage, readSection } from '../src/lib/psig.mjs';
import { CHECKER, hasRust, rustBin, tempDir } from './fixture.mjs';
import { skipUnless } from './strict.mjs';

/** @param {Buffer} b */
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

test(
  'a .psig the engine writes reads the same in JS: header, section table, signature and image',
  { skip: skipUnless(hasRust, 'Rust binary not built') },
  (t) => {
    const dir = tempDir('psig', t);
    const png = join(dir, 'render.png');
    writeFileSync(png, CHECKER);
    const out = join(dir, 'baseline.psig');
    const entry = {
      id: 'components-alpha--default',
      story: 'components-alpha--default',
      mode: 'dark',
      state: null,
    };
    const env = { id: 'env-1', os: 'test' };
    // `pxsig serve`'s capture: entry, env, the detail channel and the image, in one file.
    const served = spawnSync(rustBin, ['serve'], {
      input: `${JSON.stringify({ id: 1, method: 'capture', params: { png, out, grid: 16, detail: true, entry, env } })}\n`,
      encoding: 'utf8',
    });
    assert.equal(served.status, 0, served.stderr);
    const answer = JSON.parse(served.stdout.trim());
    assert.equal(answer.error, undefined, answer.error);
    assert.equal(answer.result.detail, true);

    // The header: what the engine itself prints (`pxsig cat`) is what JS reads.
    const cat = spawnSync(rustBin, ['cat', out], { encoding: 'utf8' });
    assert.equal(cat.status, 0, cat.stderr);
    const header = /** @type {NonNullable<ReturnType<typeof readHeader>>} */ (readHeader(out));
    assert.deepEqual(header, JSON.parse(cat.stdout));
    assert.equal(header.format, 'psig');
    assert.deepEqual(header.entry, entry);
    assert.deepEqual(header.env, env);
    assert.ok(header.record?.detail, 'the record carries the detail channel');

    // The section table: every section, in order, at the offsets JS computes, sha256 intact.
    const sections = header.sections ?? [];
    assert.deepEqual(
      sections.map((s) => s.name),
      ['sig', 'image']
    );
    const bytes = readFileSync(out);
    let at = 10 + bytes.readUInt32LE(6);
    for (const s of sections) {
      const body = /** @type {Buffer} */ (readSection(out, s.name));
      assert.equal(body.length, s.length, s.name);
      assert.equal(sha256(body), s.sha256, `${s.name} sha256`);
      assert.ok(body.equals(bytes.subarray(at, at + s.length)), `${s.name} at its offset`);
      at += s.length;
    }
    assert.equal(at, bytes.length, 'nothing after the last section');
    assert.equal(readSection(out, 'nope'), null);

    // The signature: the same bytes the engine's plain spec v1 record carries as base64.
    const config = /** @type {{ grid?: number }} */ (header.record?.config);
    const grid = config.grid;
    assert.equal(grid, 16);
    const json = join(dir, 'render.pxsig.json');
    const cap = spawnSync(rustBin, ['capture', png, '--out', json, '--grid', String(grid)], {
      encoding: 'utf8',
    });
    assert.equal(cap.status, 0, cap.stderr);
    const record = JSON.parse(readFileSync(json, 'utf8'));
    const sig = /** @type {Buffer} */ (readSection(out, 'sig'));
    assert.ok(sig.equals(Buffer.from(record.sig, 'base64')), 'sig section = the record’s sig');
    assert.equal(sig.length, 16 * 16 * 3);
    assert.equal(header.record?.sha256, record.sha256);

    // The image: the render, byte for byte, as JS and the engine (`cat --image`) each read it.
    assert.ok(hasImage(out));
    assert.ok(/** @type {Buffer} */ (readImage(out)).equals(CHECKER));
    const back = join(dir, 'back.png');
    const img = spawnSync(rustBin, ['cat', out, '--image', back], { encoding: 'utf8' });
    assert.equal(img.status, 0, img.stderr);
    assert.ok(readFileSync(back).equals(CHECKER));
  }
);

/**
 * A `.psig` written by hand: "PSIG", the u16 container version, the u32 header length, the header,
 * then `body`.
 * @param {object | string} header
 * @param {Buffer} body
 * @param {number} [version]
 */
function container(header, body, version = 1) {
  const head = Buffer.from(typeof header === 'string' ? header : JSON.stringify(header));
  const pre = Buffer.alloc(10);
  pre.write('PSIG', 0, 'latin1');
  pre.writeUInt16LE(version, 4);
  pre.writeUInt32LE(head.length, 6);
  return Buffer.concat([pre, head, body]);
}

test('the JS reader applies reading rules 1-3 to the section it returns, and never throws', (t) => {
  const dir = tempDir('psig-rules', t);
  const image = Buffer.from('png bytes');
  const section = { name: 'image', length: image.length, sha256: sha256(image) };
  /** @param {object} h */
  const none = (h) => ({ encryption: 'none', ...h });
  /** @type {Record<string, Buffer>} */
  const files = {
    good: container(none({ sections: [section] }), image),
    badHeader: container('{bad}', image),
    nullHeader: container('null', image),
    version2: container(none({ sections: [section] }), image, 2),
    encrypted: container({ encryption: 'aes', sections: [section] }, image),
    noEncryption: container({ sections: [section] }, image),
    nullSection: container(none({ sections: [null, section] }), image),
    stringSections: container(none({ sections: 'x' }), image),
    badLength: container(none({ sections: [{ ...section, length: '9' }] }), image),
    wrongSha: container(
      none({ sections: [{ ...section, sha256: sha256(Buffer.from('x')) }] }),
      image
    ),
    noSha: container(none({ sections: [{ name: 'image', length: image.length }] }), image),
    short: container(none({ sections: [{ ...section, length: image.length + 5 }] }), image),
  };
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), bytes);
  const at = (/** @type {string} */ name) => join(dir, name);
  assert.ok(/** @type {Buffer} */ (readImage(at('good'))).equals(image));
  assert.ok(readHeader(at('good')));
  const unreadable = ['badHeader', 'nullHeader', 'version2', 'encrypted', 'noEncryption'];
  for (const name of [...unreadable, 'nullSection', 'stringSections', 'badLength']) {
    assert.equal(readHeader(at(name)), null, `${name}: header`);
    assert.equal(hasImage(at(name)), false, `${name}: hasImage`);
  }
  for (const name of Object.keys(files).filter((n) => n !== 'good')) {
    assert.equal(readSection(at(name), 'image'), null, `${name}: section`);
    assert.equal(readImage(at(name)), null, `${name}: image`);
  }
});

test('a header length past the end of the file is refused before anything is allocated', (t) => {
  const dir = tempDir('psig-len', t);
  /** @param {number} len @param {string} [head] */
  const file = (len, head = '{"encryption":"none"}') => {
    const pre = Buffer.alloc(10);
    pre.write('PSIG', 0, 'latin1');
    pre.writeUInt16LE(1, 4);
    pre.writeUInt32LE(len, 6);
    const f = join(dir, `${len}.psig`);
    writeFileSync(f, Buffer.concat([pre, Buffer.from(head), Buffer.alloc(54 - head.length)]));
    return f;
  };
  assert.deepEqual(readHeader(file(21)), { encryption: 'none' }, 'a header inside the file');
  const rss = process.memoryUsage().rss;
  // A 64-byte file whose prefix claims a 512 MiB header.
  assert.equal(readHeader(file(0x1fffffe0)), null);
  assert.equal(hasImage(file(0x1fffffe0)), false);
  assert.ok(process.memoryUsage().rss - rss < 64 * 1024 * 1024, 'nothing the size of the claim');
  assert.equal(readHeader(file(55)), null, 'one byte past the end');
});
