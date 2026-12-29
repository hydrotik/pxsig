/**
 * png.mjs — the scripts' PNG helpers: a small RGBA encoder for synthetic images (bench/fixtures.mjs,
 * install-smoke.mjs) and the lossless compression the product shots get (showcase-shots.mjs,
 * workflow-shot.mjs).
 *
 * Zero dependencies.
 */
import { spawnSync } from 'node:child_process';
import { crc32, deflateSync } from 'node:zlib';

/** @type {(type: string, data: Buffer) => Buffer} */
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

/**
 * A w×h RGBA PNG, every pixel opaque.
 * @param {number} w
 * @param {number} h
 * @param {(x: number, y: number) => number[]} px each pixel's [r, g, b]
 * @returns {Buffer}
 */
export function png(w, h, px) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = px(x, y);
      raw.set([r, g, b, 255], y * (w * 4 + 1) + 1 + x * 4);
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

/** @param {string} tool */
const onPath = (tool) => spawnSync(tool, ['--help'], { stdio: 'ignore' }).error === undefined;

/**
 * Compress a PNG in place, losslessly, with oxipng or else zopflipng when one is on the PATH;
 * with neither, the file is left as it is.
 * @param {string} file
 */
export function compressPng(file) {
  if (onPath('oxipng'))
    spawnSync('oxipng', ['-o', '4', '--strip', 'safe', file], { stdio: 'ignore' });
  else if (onPath('zopflipng')) spawnSync('zopflipng', ['-y', file, file], { stdio: 'ignore' });
}
