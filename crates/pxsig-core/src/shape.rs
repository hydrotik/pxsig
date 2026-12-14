//! Is a change only colour, or did something move, appear or disappear? A port of
//! `packages/pxsig/src/lib/shape.mjs`'s ink test, with its constants unchanged.
//!
//! Each image gets an "ink" mask: the pixels that differ from the page background, taken from the
//! pixel at (2, 2). The masks are compared colour-blind, forgiving 2 px of edge growth, so
//! anti-aliasing and text that crosses the threshold after a contrast bump do not count. A recolour
//! keeps its ink where it was; moved, added or removed content does not. A size change is always
//! `shape`. Tuned to over-report: a false `shape` costs one look, a false `colour` hides a change.

use serde::Serialize;

use crate::color::Rgba;

/// Share of the baseline's ink (%) at which the change is `shape`.
pub const SHAPE_PCT: f64 = 0.2;
/// Added plus removed ink pixels at which the change is `shape`.
pub const SHAPE_PX: usize = 20;
/// How far ink may grow at its edges and still be in place.
pub const DILATE: usize = 2;
/// Summed RGB distance from the background above which a pixel is ink.
pub const INK_TOLERANCE: u32 = 24;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Colour,
    Shape,
}

/// The ink test's result (`classify` in shape.mjs). The counts are `None` after a size change.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ink {
    pub kind: Kind,
    pub reason: String,
    pub added: Option<usize>,
    pub removed: Option<usize>,
    pub ink_px: Option<usize>,
    pub shape_pct: Option<f64>,
}

/// An image's ink: 1 where a pixel differs from the background, pixel `2w + 2` (row-major). An
/// image with fewer pixels has no ink (as in shape.mjs, where every distance is then NaN).
fn ink((data, w, h): Rgba) -> Vec<u8> {
    let o = (2 * w + 2) * 4;
    let Some(bg) = data.get(o..o + 3).filter(|_| 2 * w + 2 < w * h) else {
        return vec![0; w * h];
    };
    data.as_chunks::<4>()
        .0
        .iter()
        .take(w * h)
        .map(|p| {
            let d: u32 = (0..3).map(|c| u32::from(p[c].abs_diff(bg[c]))).sum();
            u8::from(d > INK_TOLERANCE)
        })
        .collect()
}

/// The ink grown by [`DILATE`] pixels in every direction (a square).
fn dilate(m: &[u8], w: usize, h: usize) -> Vec<u8> {
    let mut out = vec![0u8; w * h];
    for y in 0..h {
        for x in 0..w {
            if m[y * w + x] == 0 {
                continue;
            }
            for yy in y.saturating_sub(DILATE)..(y + DILATE + 1).min(h) {
                out[yy * w + x.saturating_sub(DILATE)..yy * w + (x + DILATE + 1).min(w)].fill(1);
            }
        }
    }
    out
}

/// Classify the change from `base` to `cur` as colour or shape.
pub fn classify(base: Rgba, cur: Rgba) -> Ink {
    let ((_, aw, ah), (_, bw, bh)) = (base, cur);
    if (aw, ah) != (bw, bh) {
        return Ink {
            kind: Kind::Shape,
            reason: format!("size {aw}×{ah} → {bw}×{bh}"),
            added: None,
            removed: None,
            ink_px: None,
            shape_pct: None,
        };
    }
    let (a, b) = (ink(base), ink(cur));
    let (da, db) = (dilate(&a, aw, ah), dilate(&b, bw, bh));
    let (mut added, mut removed, mut ink_px) = (0usize, 0usize, 0usize);
    for i in 0..a.len() {
        ink_px += usize::from(a[i]);
        added += usize::from(b[i] != 0 && da[i] == 0);
        removed += usize::from(a[i] != 0 && db[i] == 0);
    }
    let shape_pct = ((added + removed) as f64 / ink_px.max(1) as f64 * 10000.0).round() / 100.0;
    let shape = shape_pct >= SHAPE_PCT || added + removed >= SHAPE_PX;
    Ink {
        kind: if shape { Kind::Shape } else { Kind::Colour },
        reason: if shape {
            format!("{added} px of content added, {removed} removed ({shape_pct}% of the ink)")
        } else {
            "content in place; colour only".to_string()
        },
        added: Some(added),
        removed: Some(removed),
        ink_px: Some(ink_px),
        shape_pct: Some(shape_pct),
    }
}
