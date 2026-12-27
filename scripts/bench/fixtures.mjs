/**
 * fixtures.mjs — the seeded random numbers, the images (lib/png.mjs) and the `.psig` template that
 * generate-store.mjs builds its synthetic store from.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { png } from '../lib/png.mjs';

/** @import { PsigTemplate } from './types.js' */

/** mulberry32: small, seeded, the same sequence on every OS. */
/** @param {number} seed */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The render every entry has: a checkerboard. */
/** @type {(x: number, y: number) => number[]} */
const checker = (x, y) => (((x >> 4) + (y >> 4)) % 2 ? [230, 230, 230] : [40, 60, 90]);
// A band of seeded noise across the top, so each baseline is about 90 KB, within the range of real
// ones (the pxsig repository's own committed baselines run from 31 to 264 KB, median 136 KB):
// reading and hashing baselines costs close to what it does in a real store.
const W = 480;
const H = 320;
const NOISE_ROWS = 52;
const noise = (() => {
  const r = rng(7);
  return Array.from({ length: W * NOISE_ROWS }, () => [0, 0, 0].map(() => Math.floor(r() * 256)));
})();
/** @type {(x: number, y: number) => number[]} */
const base = (x, y) => (y < NOISE_ROWS ? noise[y * W + x] : checker(x, y));
export const IMAGE = png(W, H, base);
export const CHANGED = png(W, H, (x, y) =>
  x > 160 && x < 320 && y > 100 && y < 260 ? [220, 20, 20] : base(x, y)
);

export const sha = (/** @type {Buffer} */ buf) => createHash('sha256').update(buf).digest('hex');

/** One real `.psig` from the engine, split so each entry's copy only changes the header's id. */
/**
 * @param {string} bin
 * @param {string} scratch
 * @returns {PsigTemplate}
 */
export function template(bin, scratch) {
  const pngPath = join(scratch, 't.png');
  writeFileSync(pngPath, IMAGE);
  const run = (/** @type {string[]} */ args) => {
    const r = spawnSync(bin, args, { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${bin} ${args[0]}: ${r.stderr || r.error?.message}`);
  };
  run(['capture', pngPath, '--out', join(scratch, 't.json'), '--grid', '16']);
  run([
    'pack',
    join(scratch, 't.json'),
    '--out',
    join(scratch, 't.psig'),
    '--entry',
    '{"id":"t"}',
    '--image',
    pngPath,
  ]);
  const buf = readFileSync(join(scratch, 't.psig'));
  const len = buf.readUInt32LE(6);
  return {
    // The engine's own header JSON (spec section 5).
    header: /** @type {PsigTemplate['header']} */ (
      JSON.parse(buf.subarray(10, 10 + len).toString('utf8'))
    ),
    body: buf.subarray(10 + len),
  };
}
/**
 * @param {PsigTemplate} t
 * @param {string} id
 * @param {unknown} [createdAt]
 */
export function psig(t, id, createdAt = t.header.record?.createdAt) {
  const header = Buffer.from(
    JSON.stringify({ ...t.header, entry: { id }, record: { ...t.header.record, createdAt } })
  );
  const pre = Buffer.alloc(10);
  pre.write('PSIG', 0, 'latin1');
  pre.writeUInt16LE(t.header.container ?? 1, 4);
  pre.writeUInt32LE(header.length, 6);
  return Buffer.concat([pre, header, t.body]);
}
