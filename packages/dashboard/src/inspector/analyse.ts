/**
 * In-browser pixel analysis for the inspector — the same algorithm as the Rust
 * `pixel_diff` (pxsig-core/src/pixeldiff.rs), live under the tolerance slider:
 * a changed-pixel mask, the dimmed "pixel diff" view, the highlight overlay, and
 * change regions (8px tiles holding a changed pixel, joined 8-way, largest first). Past the
 * engine's area bound (`MAX_AREA_RATIO`) it counts the changed pixels only, as the engine does.
 */
import type { Region } from '../data';

export interface Analysis {
  W: number;
  H: number;
  changed: number;
  maxD: number;
  /** The dimmed pixel diff and the overlay; `null` past the area bound, with no regions. */
  diff: HTMLCanvasElement | null;
  highlight: HTMLCanvasElement | null;
  regions: Region[];
}

/**
 * How many times the larger image's own area the W x H grid may cover. Kept in step with
 * MAX_AREA_RATIO in crates/pxsig-core/src/pixeldiff.rs; test/analyse.test.mjs checks the two. Two
 * images of very different shapes (n x 1 and 1 x n) cover n² pixels together.
 */
export const MAX_AREA_RATIO = 4;

/** Whether an analysis is past the area bound: its changes are counted, not mapped. */
export const countsOnly = (analysis: Analysis | null) => !!analysis && !analysis.diff;

/** Whether the W x H grid of two sizes stays within the area bound. */
export const withinBound = (a: Pixels, b: Pixels) =>
  Math.max(a.width, b.width) * Math.max(a.height, b.height) <=
  MAX_AREA_RATIO * Math.max(a.width * a.height, b.width * b.height);

/**
 * `diffPixels`' counts with no W x H buffers: the pixels both images cover are compared, every
 * other pixel of the grid has a difference of 255. For sizes past the area bound.
 */
export function countChanged(a: Pixels, b: Pixels, tol: number) {
  const W = Math.max(a.width, b.width);
  const H = Math.max(a.height, b.height);
  const ow = Math.min(a.width, b.width);
  const oh = Math.min(a.height, b.height);
  let changed = 255 > tol ? W * H - ow * oh : 0;
  let maxD = W * H > ow * oh ? 255 : 0;
  for (let y = 0; y < oh; y++)
    for (let x = 0, i = y * a.width * 4, j = y * b.width * 4; x < ow; x++, i += 4, j += 4) {
      let d = 0;
      for (let c = 0; c < 4; c++) {
        const v = a.data[i + c] - b.data[j + c];
        if (v > d) d = v;
        else if (-v > d) d = -v;
      }
      if (d > maxD) maxD = d;
      if (d > tol) changed++;
    }
  return { W, H, changed, maxD };
}

export const canvasOf = (w: number, h: number) =>
  Object.assign(document.createElement('canvas'), { width: w, height: h });

export function readPixels(img: HTMLImageElement): ImageData | null {
  try {
    const c = canvasOf(img.naturalWidth, img.naturalHeight);
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, c.width, c.height);
  } catch {
    return null; // file:// taints the canvas
  }
}

/** RGBA pixels: an ImageData, or the same fields from a decoded PNG. */
export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/**
 * Compares two images pixel by pixel on a W x H grid (the larger of each side). A pixel's
 * difference is its largest channel difference; a pixel outside either image counts as a
 * difference of 255; a pixel is changed when its difference is above `tol`. Writes the dimmed
 * pixel diff into `diff` and the overlay into `highlight` (both W x H RGBA, zeroed), and returns
 * the changed-pixel mask, the count and the largest channel difference.
 */
export function diffPixels(
  a: Pixels,
  b: Pixels,
  tol: number,
  diff: Uint8ClampedArray,
  highlight: Uint8ClampedArray
) {
  const W = Math.max(a.width, b.width);
  const H = Math.max(a.height, b.height);
  const A = a.data;
  const B = b.data;
  const aw = a.width;
  const bw = b.width;
  const mask = new Uint8Array(W * H);
  let changed = 0;
  let maxD = 0;
  for (let y = 0; y < H; y++) {
    const rowA = y < a.height;
    const rowB = y < b.height;
    for (let x = 0, p = y * W, i = y * aw * 4, j = y * bw * 4; x < W; x++, p++, i += 4, j += 4) {
      const inA = rowA && x < aw;
      const inB = rowB && x < bw;
      let d = 255;
      if (inA && inB) {
        let v = A[i] - B[j];
        d = v < 0 ? -v : v;
        v = A[i + 1] - B[j + 1];
        if (v < 0) v = -v;
        if (v > d) d = v;
        v = A[i + 2] - B[j + 2];
        if (v < 0) v = -v;
        if (v > d) d = v;
        v = A[i + 3] - B[j + 3];
        if (v < 0) v = -v;
        if (v > d) d = v;
      }
      if (d > maxD) maxD = d;
      const o = p * 4;
      if (d > tol) {
        mask[p] = 1;
        changed++;
        diff[o] = 255;
        diff[o + 2] = 153;
        diff[o + 3] = 255;
        highlight[o] = 255;
        highlight[o + 2] = 153;
        highlight[o + 3] = 150;
      } else {
        const S = inB ? B : A;
        const k = inB ? j : i;
        diff[o] = diff[o + 1] = diff[o + 2] = 0.2126 * S[k] + 0.7152 * S[k + 1] + 0.0722 * S[k + 2];
        diff[o + 3] = 64;
      }
    }
  }
  return { W, H, mask, changed, maxD };
}

export function analyse(pa: ImageData, pb: ImageData, tol: number): Analysis {
  if (!withinBound(pa, pb))
    return { ...countChanged(pa, pb, tol), diff: null, highlight: null, regions: [] };
  const W = Math.max(pa.width, pb.width);
  const H = Math.max(pa.height, pb.height);
  const diff = canvasOf(W, H);
  const highlight = canvasOf(W, H);
  const dImg = diff.getContext('2d')!.createImageData(W, H);
  const hImg = highlight.getContext('2d')!.createImageData(W, H);
  const { mask, changed, maxD } = diffPixels(pa, pb, tol, dImg.data, hImg.data);
  diff.getContext('2d')!.putImageData(dImg, 0, 0);
  highlight.getContext('2d')!.putImageData(hImg, 0, 0);
  return { W, H, changed, maxD, diff, highlight, regions: regionsOf(mask, W, H, 8).slice(0, 200) };
}

export function regionsOf(mask: Uint8Array, W: number, H: number, T: number): Region[] {
  const tw = Math.ceil(W / T);
  const th = Math.ceil(H / T);
  const tiles = new Uint8Array(tw * th);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) if (mask[y * W + x]) tiles[((y / T) | 0) * tw + ((x / T) | 0)] = 1;
  const seen = new Uint8Array(tw * th);
  const out: Region[] = [];
  for (let t = 0; t < tiles.length; t++) {
    if (!tiles[t] || seen[t]) continue;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -1;
    let y1 = -1;
    const q = [t];
    seen[t] = 1;
    while (q.length) {
      const u = q.pop()!;
      const ux = u % tw;
      const uy = (u / tw) | 0;
      x0 = Math.min(x0, ux);
      y0 = Math.min(y0, uy);
      x1 = Math.max(x1, ux);
      y1 = Math.max(y1, uy);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const vx = ux + dx;
          const vy = uy + dy;
          if (vx < 0 || vy < 0 || vx >= tw || vy >= th) continue;
          const v = vy * tw + vx;
          if (tiles[v] && !seen[v]) {
            seen[v] = 1;
            q.push(v);
          }
        }
    }
    const x = x0 * T;
    const y = y0 * T;
    const w = Math.min(W, (x1 + 1) * T) - x;
    const h = Math.min(H, (y1 + 1) * T) - y;
    let px = 0;
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) px += mask[yy * W + xx];
    out.push({ x, y, w, h, px });
  }
  return out.sort((a, b) => b.px - a.px || a.y - b.y || a.x - b.x);
}

/** Keep only the red (changed) cells of a signature heatmap, transparent elsewhere. */
export function cellsLayer(heat: HTMLImageElement): HTMLCanvasElement | null {
  const px = readPixels(heat);
  if (!px) return null;
  for (let i = 0; i < px.data.length; i += 4) {
    const red = px.data[i] - Math.max(px.data[i + 1], px.data[i + 2]);
    px.data[i + 3] = red > 40 ? Math.min(255, 80 + red) : 0;
  }
  const c = canvasOf(px.width, px.height);
  c.getContext('2d')!.putImageData(px, 0, 0);
  return c;
}

export const loadImg = (src: string) =>
  new Promise<HTMLImageElement | null>((ok) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => ok(im);
    im.onerror = () => ok(null);
    im.src = src;
  });

export const hex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
