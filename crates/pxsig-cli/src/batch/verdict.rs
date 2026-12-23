//! A row's verdict: the rules a render is judged by against its baseline, for `check`,
//! `compare` and `pxsig serve`'s `compare`.

use std::fs;
use std::path::Path;

use anyhow::{Context, Result};
use serde_json::{json, Value};

use pxsig_core::{compare_with_detail, CompareResult, GateThresholds};

use super::Baseline;
use crate::io;

/// The grid and detail rules, then the color rule (`super::color`) when they pass.
pub fn compare_png(png: &Path, b: &Baseline, gate: &GateThresholds) -> Result<CompareResult> {
    Ok(compare_png_differs(png, b, gate)?.0)
}

/// [compare_png], and the row's `differs` (`super::color::apply`).
pub(super) fn compare_png_differs(
    png: &Path,
    b: &Baseline,
    gate: &GateThresholds,
) -> Result<(CompareResult, Option<bool>)> {
    let bytes = fs::read(png).with_context(|| format!("PNG not found: {}", png.display()))?;
    let (data, w, h) = io::decode_png_bytes(&bytes, png)?;
    let mut r = compare_rgba(&data, w, h, b, gate);
    let differs = super::color::apply(&mut r, b, png, &bytes, (&data, w, h), gate)?;
    Ok((r, differs))
}

pub fn compare_rgba(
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
pub fn metrics_json(r: &CompareResult, threshold: f64) -> Value {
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

pub fn detail_json(r: &CompareResult) -> Value {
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
