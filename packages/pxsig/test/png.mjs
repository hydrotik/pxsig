/**
 * png.mjs — PNG fixtures with no dependencies: `png(w, h, px)` and the two renders fixture.mjs's
 * stores hold (a checkerboard, and the same with a red block). fixture.mjs re-exports them.
 */
import { deflateSync } from 'node:zlib';

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
/** @param {Buffer} buf */
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
/**
 * @param {string} type
 * @param {Buffer} data
 */
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
/**
 * A w×h RGBA PNG; `px(x, y)` → [r, g, b].
 * @param {number} w
 * @param {number} h
 * @param {(x: number, y: number) => number[]} px
 */
export function png(w, h, px) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b] = px(x, y);
      raw.set([r, g, b, 255], y * (w * 4 + 1) + 1 + x * 4);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
export const CHECKER = png(128, 128, (x, y) =>
  ((x >> 4) + (y >> 4)) % 2 ? [230, 230, 230] : [40, 60, 90]
);
export const BROKEN = png(128, 128, (x, y) =>
  x > 24 && x < 104 && y > 24 && y < 104
    ? [220, 20, 20]
    : ((x >> 4) + (y >> 4)) % 2
      ? [230, 230, 230]
      : [40, 60, 90]
);
