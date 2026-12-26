/**
 * The inspector's pixel analysis (src/inspector/analyse.ts): `diffPixels` gives, pixel for pixel,
 * what the per-pixel definition below gives, on the sample pair the dashboard check serves and on
 * pairs of different sizes, at several tolerances; past the area bound, `countChanged` gives the
 * definition's counts.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sampleImages } from '../../pxsig/src/dashboard-check/server.mjs';
import {
  MAX_AREA_RATIO,
  countChanged,
  diffPixels,
  regionsOf,
  withinBound,
} from '../src/inspector/analyse.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const { PNG } = createRequire(path.join(here, '../../pxsig/package.json'))('pngjs');

/** The analysis as defined: one pixel at a time, through Math.max and Math.abs. */
function reference(pa, pb, tol) {
  const W = Math.max(pa.width, pb.width);
  const H = Math.max(pa.height, pb.height);
  const mask = new Uint8Array(W * H);
  const diff = new Uint8ClampedArray(W * H * 4);
  const highlight = new Uint8ClampedArray(W * H * 4);
  let changed = 0;
  let maxD = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const inA = x < pa.width && y < pa.height;
      const inB = x < pb.width && y < pb.height;
      const i = (y * pa.width + x) * 4;
      const j = (y * pb.width + x) * 4;
      const o = (y * W + x) * 4;
      let d = 255;
      if (inA && inB)
        d = Math.max(...[0, 1, 2, 3].map((c) => Math.abs(pa.data[i + c] - pb.data[j + c])));
      if (d > maxD) maxD = d;
      if (d > tol) {
        mask[y * W + x] = 1;
        changed++;
        diff.set([255, 0, 153, 255], o);
        highlight.set([255, 0, 153, 150], o);
      } else {
        const src = inB ? pb : pa;
        const k = inB ? j : i;
        const lum = 0.2126 * src.data[k] + 0.7152 * src.data[k + 1] + 0.0722 * src.data[k + 2];
        diff[o] = diff[o + 1] = diff[o + 2] = lum;
        diff[o + 3] = 64;
      }
    }
  return { W, H, mask, changed, maxD, diff, highlight };
}

const decode = (/** @type {Buffer} */ png) => PNG.sync.read(png);

/** Runs both on a pair and compares every output. */
function same(pa, pb, tol) {
  const want = reference(pa, pb, tol);
  const diff = new Uint8ClampedArray(want.W * want.H * 4);
  const highlight = new Uint8ClampedArray(want.W * want.H * 4);
  const got = diffPixels(pa, pb, tol, diff, highlight);
  assert.deepEqual(
    [got.W, got.H, got.changed, got.maxD],
    [want.W, want.H, want.changed, want.maxD]
  );
  assert.deepEqual(got.mask, want.mask);
  assert.deepEqual(diff, want.diff);
  assert.deepEqual(highlight, want.highlight);
  assert.deepEqual(regionsOf(got.mask, got.W, got.H, 8), regionsOf(want.mask, want.W, want.H, 8));
  return got;
}

test('the sample pair: the same mask, views and regions as the definition', () => {
  const { baseline, render } = sampleImages();
  const [a, b] = [decode(baseline), decode(render)];
  for (const tol of [0, 8, 40, 255]) {
    const got = same(a, b, tol);
    if (tol < 255) assert.ok(got.changed > 0, `tolerance ${tol} finds the moved button`);
  }
});

test('pairs of different sizes: the same as the definition, outside either image too', () => {
  const a = decode(sampleImages(320, 200).baseline);
  const b = decode(sampleImages(300, 220).render);
  for (const tol of [0, 40, 255]) {
    same(a, b, tol);
    same(b, a, tol);
  }
});

/** Seeded RGBA noise, alpha included: every channel and the luminance weights take part. */
function noise(width, height, seed) {
  const data = new Uint8ClampedArray(width * height * 4);
  let s = seed;
  for (let i = 0; i < data.length; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    data[i] = s >>> 24;
  }
  return { data, width, height };
}

test('noise pairs, alpha and every channel varying: the same as the definition', () => {
  for (const tol of [0, 64, 128, 200, 255]) {
    same(noise(64, 48, 1), noise(64, 48, 2), tol);
    same(noise(64, 48, 3), noise(50, 60, 4), tol);
  }
});

test("the area bound is the engine's MAX_AREA_RATIO", () => {
  const rs = readFileSync(
    new URL('../../../crates/pxsig-core/src/pixeldiff.rs', import.meta.url),
    'utf8'
  );
  const engine = rs.match(/pub const MAX_AREA_RATIO: usize = (\d+);/);
  assert.ok(engine, 'pixeldiff.rs defines MAX_AREA_RATIO');
  assert.equal(MAX_AREA_RATIO, Number(engine[1]));
});

test("the area bound: four times the larger image's area, the edge included", () => {
  const px = (width, height) => ({ data: new Uint8ClampedArray(0), width, height });
  assert.equal(withinBound(px(64, 48), px(50, 60)), true);
  assert.equal(withinBound(px(100, 1), px(1, 4)), true, '100 x 4 is four times 100 x 1');
  assert.equal(withinBound(px(100, 1), px(1, 5)), false);
  assert.equal(withinBound(px(200, 1), px(1, 200)), false);
});

test('past the bound and within it: the counts of the definition', () => {
  for (const tol of [0, 64, 255]) {
    for (const [a, b] of [
      [noise(200, 1, 5), noise(1, 200, 6)],
      [noise(64, 48, 3), noise(50, 60, 4)],
      [noise(64, 48, 1), noise(64, 48, 2)],
    ]) {
      const want = reference(a, b, tol);
      assert.deepEqual(countChanged(a, b, tol), {
        W: want.W,
        H: want.H,
        changed: want.changed,
        maxD: want.maxD,
      });
    }
  }
});
