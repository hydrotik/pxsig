//! Full-resolution pixel diff between two renders, for the inspector and the
//! PR summary: changed-pixel count, the changed mask, and the change regions
//! (8px tiles holding a changed pixel, joined 8-way, largest first) — the same
//! algorithm the dashboard runs in the browser, so both agree within the
//! [`MAX_AREA_RATIO`] bound. Past it, the engine reports the counts only.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Region {
    pub x: usize,
    pub y: usize,
    pub w: usize,
    pub h: usize,
    /// Changed pixels inside the box.
    pub px: usize,
}

#[derive(Debug, Clone)]
pub struct PixelDiff {
    pub width: usize,
    pub height: usize,
    pub changed: usize,
    pub max_delta: u8,
    /// `width*height`, 1 where the max channel delta exceeds the tolerance; `None` when the
    /// sizes differ by more than [`MAX_AREA_RATIO`] allows (`regions` is then empty).
    pub mask: Option<Vec<u8>>,
    pub regions: Vec<Region>,
}

pub const REGION_TILE: usize = 8;

/// How many times the larger image's own area the diff may cover. Two images of very different
/// shapes (n×1 and 1×n) cover n² pixels together; past this, the diff counts the changed pixels
/// but makes no mask and no regions. The dashboard's inspector has the same bound
/// (packages/dashboard/src/inspector/analyse.ts); its analyse.test.mjs checks the two agree.
pub const MAX_AREA_RATIO: usize = 4;

/// The largest channel difference of pixel (x, y), inside both images.
fn delta(a: &[u8], aw: usize, b: &[u8], bw: usize, x: usize, y: usize) -> u8 {
    let (i, j) = ((y * aw + x) * 4, (y * bw + x) * 4);
    (0..4)
        .map(|c| a[i + c].abs_diff(b[j + c]))
        .max()
        .unwrap_or(0)
}

/// Diff two RGBA images. Pixels outside one image (a size change) count as changed. When the
/// two sizes together cover more than [`MAX_AREA_RATIO`] times the larger image's area, there is
/// no mask and no regions: only the counts.
pub fn pixel_diff(
    a: &[u8],
    aw: usize,
    ah: usize,
    b: &[u8],
    bw: usize,
    bh: usize,
    tolerance: u8,
) -> PixelDiff {
    let (w, h) = (aw.max(bw), ah.max(bh));
    let area = w.saturating_mul(h);
    if area > MAX_AREA_RATIO.saturating_mul((aw * ah).max(bw * bh)) {
        return counts_only(a, aw, ah, b, bw, bh, tolerance);
    }
    let mut mask = vec![0u8; area];
    let (mut changed, mut max_delta) = (0usize, 0u8);
    for y in 0..h {
        for x in 0..w {
            let d = if x < aw && y < ah && x < bw && y < bh {
                delta(a, aw, b, bw, x, y)
            } else {
                255
            };
            max_delta = max_delta.max(d);
            if d > tolerance {
                mask[y * w + x] = 1;
                changed += 1;
            }
        }
    }
    let regions = regions_of(&mask, w, h, REGION_TILE);
    PixelDiff {
        width: w,
        height: h,
        changed,
        max_delta,
        mask: Some(mask),
        regions,
    }
}

/// [`pixel_diff`]'s counts without its mask: the pixels both images cover are compared, every
/// other pixel of the two sizes counts as changed.
fn counts_only(
    a: &[u8],
    aw: usize,
    ah: usize,
    b: &[u8],
    bw: usize,
    bh: usize,
    tolerance: u8,
) -> PixelDiff {
    let (w, h) = (aw.max(bw), ah.max(bh));
    let (ow, oh) = (aw.min(bw), ah.min(bh));
    // The sizes differ, so some pixel lies outside one image: its delta is 255.
    let mut changed = if 255 > tolerance {
        w.saturating_mul(h) - ow * oh
    } else {
        0
    };
    for y in 0..oh {
        for x in 0..ow {
            if delta(a, aw, b, bw, x, y) > tolerance {
                changed += 1;
            }
        }
    }
    PixelDiff {
        width: w,
        height: h,
        changed,
        max_delta: 255,
        mask: None,
        regions: Vec::new(),
    }
}

/// Connected boxes of changed tiles, sorted by changed pixels (desc), then position.
pub fn regions_of(mask: &[u8], w: usize, h: usize, t: usize) -> Vec<Region> {
    let (tw, th) = (w.div_ceil(t), h.div_ceil(t));
    let mut tiles = vec![false; tw * th];
    for y in 0..h {
        for x in 0..w {
            if mask[y * w + x] != 0 {
                tiles[(y / t) * tw + x / t] = true;
            }
        }
    }
    let mut seen = vec![false; tw * th];
    let mut out = Vec::new();
    let mut stack = Vec::new();
    for start in 0..tiles.len() {
        if !tiles[start] || seen[start] {
            continue;
        }
        seen[start] = true;
        stack.push(start);
        let (mut x0, mut y0, mut x1, mut y1) = (usize::MAX, usize::MAX, 0, 0);
        while let Some(u) = stack.pop() {
            let (ux, uy) = (u % tw, u / tw);
            x0 = x0.min(ux);
            y0 = y0.min(uy);
            x1 = x1.max(ux);
            y1 = y1.max(uy);
            for dy in -1i64..=1 {
                for dx in -1i64..=1 {
                    let (vx, vy) = (ux as i64 + dx, uy as i64 + dy);
                    if vx < 0 || vy < 0 || vx >= tw as i64 || vy >= th as i64 {
                        continue;
                    }
                    let v = vy as usize * tw + vx as usize;
                    if tiles[v] && !seen[v] {
                        seen[v] = true;
                        stack.push(v);
                    }
                }
            }
        }
        let (x, y) = (x0 * t, y0 * t);
        let (rw, rh) = (((x1 + 1) * t).min(w) - x, ((y1 + 1) * t).min(h) - y);
        let mut px = 0;
        for yy in y..y + rh {
            px += mask[yy * w + x..yy * w + x + rw]
                .iter()
                .filter(|&&m| m != 0)
                .count();
        }
        out.push(Region {
            x,
            y,
            w: rw,
            h: rh,
            px,
        });
    }
    out.sort_by(|p, q| q.px.cmp(&p.px).then(p.y.cmp(&q.y)).then(p.x.cmp(&q.x)));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_two_separate_regions() {
        let (w, h) = (64, 32);
        let a = vec![200u8; w * h * 4];
        let mut b = a.clone();
        for (x, y) in [(2, 2), (3, 2), (50, 20)] {
            b[(y * w + x) * 4] = 0;
        }
        let d = pixel_diff(&a, w, h, &b, w, h, 16);
        assert_eq!(d.changed, 3);
        assert_eq!(d.regions.len(), 2);
        assert_eq!(
            d.regions[0],
            Region {
                x: 0,
                y: 0,
                w: 8,
                h: 8,
                px: 2
            }
        );
    }

    #[test]
    fn size_change_counts_as_changed() {
        let a = vec![0u8; 8 * 8 * 4];
        let b = vec![0u8; 8 * 10 * 4];
        let d = pixel_diff(&a, 8, 8, &b, 8, 10, 0);
        assert_eq!(d.changed, 16);
        assert!(d.mask.is_some());
    }

    #[test]
    fn a_size_change_past_the_bound_reports_counts_without_a_mask() {
        // 20000×1 and 1×20000 together cover 20000² pixels; each image is 20000.
        let n = 20_000;
        let a = vec![0u8; n * 4];
        let b = vec![0u8; n * 4];
        let d = pixel_diff(&a, n, 1, &b, 1, n, 16);
        assert_eq!((d.width, d.height), (n, n));
        assert!(d.mask.is_none());
        assert!(d.regions.is_empty());
        assert_eq!(d.max_delta, 255);
        // Every pixel but the one both cover (identical) is changed.
        assert_eq!(d.changed, n * n - 1);
    }

    #[test]
    fn a_size_change_within_the_bound_keeps_its_mask() {
        // 4×1 and 1×4: 16 pixels together, 4 × the larger image's 4.
        let a = vec![0u8; 4 * 4];
        let b = vec![9u8; 4 * 4];
        let d = pixel_diff(&a, 4, 1, &b, 1, 4, 0);
        assert_eq!(d.mask.as_ref().map(Vec::len), Some(16));
        assert_eq!(d.changed, 16);
        let d = pixel_diff(&a, 4, 1, &b[..4 * 3], 1, 3, 0);
        assert_eq!(d.mask.map(|m| m.len()), Some(12));
    }

    #[test]
    fn the_counts_without_a_mask_match_the_full_diff() {
        let a: Vec<u8> = (0..8 * 8 * 4).map(|i| (i * 7) as u8).collect();
        let b: Vec<u8> = (0..10 * 10 * 4).map(|i| (i * 3) as u8).collect();
        // Height only (8×8 against 8×10), then width only (8×8 against 10×8).
        for (bw, bh) in [(8, 10), (10, 8)] {
            let b = &b[..bw * bh * 4];
            for t in [0, 16, 255] {
                let full = pixel_diff(&a, 8, 8, b, bw, bh, t);
                let counts = counts_only(&a, 8, 8, b, bw, bh, t);
                assert_eq!(
                    (counts.changed, counts.width, counts.height),
                    (full.changed, bw, bh)
                );
                assert_eq!(counts.max_delta, full.max_delta);
            }
        }
    }
}
