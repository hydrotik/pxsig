// serve/http.mjs `readBody`: a request's JSON body, decoded once it has all arrived (a character
// split across chunks stays whole), 400 when it does not parse, 413 past `MAX_BODY`.
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { MAX_BODY, readBody } from '../src/serve/http.mjs';
/** @import { IncomingMessage } from 'node:http' */

/** @param {Iterable<Buffer>} chunks */
const req = (chunks) =>
  /** @type {IncomingMessage} */ (/** @type {unknown} */ (Readable.from(chunks)));

test('a character split across two chunks is read whole', async () => {
  const bytes = Buffer.from(JSON.stringify({ note: 'café ✓' }));
  // Cut inside the two bytes of "é".
  const at = bytes.indexOf(0xc3) + 1;
  assert.deepEqual(await readBody(req([bytes.subarray(0, at), bytes.subarray(at)])), {
    note: 'café ✓',
  });
});

test('an empty body is {}, one that does not parse is 400', async () => {
  assert.deepEqual(await readBody(req([])), {});
  await assert.rejects(readBody(req([Buffer.from('{nope')])), { status: 400 });
});

test('a body past the limit is 413, and the promise settles', async () => {
  const chunk = Buffer.alloc(64 * 1024, 0x20);
  const n = Math.ceil(MAX_BODY / chunk.length) + 4;
  await assert.rejects(readBody(req(Array.from({ length: n }, () => chunk))), {
    status: 413,
    message: 'request body too large',
  });
  // At the limit exactly, it is read.
  const full = Buffer.concat([Buffer.from('{}'), Buffer.alloc(MAX_BODY - 2, 0x20)]);
  assert.deepEqual(await readBody(req([full])), {});
});

test('a request that fails while it is read rejects', async () => {
  const r = new Readable({ read() {} });
  const p = readBody(/** @type {IncomingMessage} */ (/** @type {unknown} */ (r)));
  r.destroy(Object.assign(new Error('aborted'), { code: 'ECONNRESET' }));
  await assert.rejects(p, { message: 'aborted' });
});
