//! A row's verdict: every rule a render is judged by against its baseline, for `check`,
//! `compare` and `pxsig serve`'s `compare`.

use std::fs;
use std::path::Path;

use anyhow::{Context, Result};
use serde_json::{json, Value};

use pxsig_core::{compare_with_detail, CompareResult, GateThresholds};

use super::Baseline;
use crate::io;

/// A render read and decoded once: its file's bytes (hashed, and held against the baseline image)
/// and its 8-bit RGBA pixels.
pub struct Render {
    pub bytes: Vec<u8>,
    pub data: Vec<u8>,
    pub w: usize,
    pub h: usize,
}

impl Render {
    pub fn read(png: &Path) -> Result<Self> {
        let bytes = fs::read(png).with_context(|| format!("PNG not found: {}", png.display()))?;
        Self::decode(bytes, png)
    }

    /// `bytes` are the file `png`'s, already read; `png` labels errors.
    pub fn decode(bytes: Vec<u8>, png: &Path) -> Result<Self> {
        let (data, w, h) = io::decode_png_bytes(&bytes, png)?;
        Ok(Self { bytes, data, w, h })
    }
}

/// A row's verdict on a render against its baseline: every rule ([judge]), with the comparison
/// it came from (`compare`, for the diff artifacts).
pub struct Judged {
    pub compare: CompareResult,
    /// `pass`, `metrics`, `reasons`, `detail`, `color`, `differs`, `note`, and the masks keys
    /// (`super::masks::annotate`).
    pub row: Value,
}

impl Judged {
    /// The final verdict, the masks' included.
    pub fn pass(&self) -> bool {
        self.row["pass"] == json!(true)
    }
}

/// The verdict on the render `png` against its baseline `b` under `gate`: the signature and detail
/// rules (`pxsig_core::compare_with_detail`), then the color rule (`super::color`) when they pass, then the masks, which fail a row whatever its
/// pixels. `base_image` is the baseline image the masks read for a baseline that records none.
/// `check`, `compare` and `pxsig serve`'s `compare` all call it, so nothing they decide from a
/// verdict (artifacts, the cache, `note`) sees one that a later rule could still change.
pub fn judge(
    png: &Path,
    cur: &Render,
    b: &Baseline,
    gate: &GateThresholds,
    base_image: Option<&[u8]>,
) -> Result<Judged> {
    let mut r = compare_rgba(&cur.data, cur.w, cur.h, b, gate);
    let differs = super::color::apply(&mut r, b, png, &cur.bytes, (&cur.data, cur.w, cur.h), gate)?;
    let mut row = json!({
        "pass": r.pass,
        "metrics": metrics_json(&r, gate.threshold),
        "reasons": r.reasons,
        "detail": detail_json(&r),
        "color": super::color::color_json(&r),
        "differs": differs,
        "note": if r.pass { "pass".to_string() } else { r.reasons.join("; ") },
    });
    super::masks::annotate(&mut row, png, b.masks.as_ref(), base_image)?;
    Ok(Judged { compare: r, row })
}

fn compare_rgba(
    data: &[u8],
    w: usize,
    h: usize,
    b: &Baseline,
    gate: &GateThresholds,
) -> CompareResult {
    let r = &b.record;
    compare_with_detail(
        &b.sig,
        &r.ahash,
        &r.dhash,
        &r.sha256,
        b.grid,
        b.detail.as_ref(),
        data,
        w,
        h,
        gate,
    )
}

/// The spec v1 `metrics` object, key for key (including `matchScore` / `threshold`).
fn metrics_json(r: &CompareResult, threshold: f64) -> Value {
    let m = &r.metrics;
    json!({
        "ssim": m.ssim,
        "matchScore": ((m.ssim * 100.0) * 1000.0).round() / 1000.0,
        "colorDiffPct": m.color_diff_pct,
        "edgeDiffPct": m.edge_diff_pct,
        "maxCellDiff": m.max_cell_diff,
        "changedCells": m.changed_cells,
        "changedCellsPct": m.changed_cells_pct,
        "psnr": if m.psnr.is_infinite() { json!("inf") } else { json!(m.psnr) },
        "ahashHamming": m.ahash_hamming,
        "dhashHamming": m.dhash_hamming,
        "identical": m.identical,
        "grid": m.grid,
        "threshold": threshold,
    })
}

fn detail_json(r: &CompareResult) -> Value {
    match &r.detail {
        Some(d) => json!({
            "changedTiles": d.changed_tiles,
            "newEdgeTiles": d.new_edge_tiles,
            "maxBlockDelta": d.max_block_delta,
            "tripped": d.tripped,
        }),
        None => Value::Null,
    }
}
