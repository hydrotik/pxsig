//! The render commands: `capture` / `compare` on one PNG, the `check` / `baseline` batch, and
//! `diff`, `affected`, `report`, `trim`, `detail-sweep`.

use std::path::{Path, PathBuf};

use anyhow::{bail, Context, Result};
use serde_json::{json, Value};

use pxsig_core::PixelDiff;

use crate::batch::{BaselineOpts, CheckOpts};
use crate::gate::GateArgs;
use crate::{affected, batch, gate, io, report, sweep, BatchArgs};

#[cfg(test)]
mod tests;

// --- capture / compare (drop-in) ----------------------------------------------------

pub(super) fn cmd_capture(
    png: &Path,
    out: Option<PathBuf>,
    grid: usize,
    detail: bool,
) -> Result<u8> {
    let grid = batch::clamp_grid(grid);
    let out = out.unwrap_or_else(|| io::default_sig_path(png));
    let r = batch::capture_png(png, &out, grid, detail, None, None)?;
    let bytes = std::fs::metadata(&out).map(|m| m.len()).unwrap_or(0);
    println!(
        "[pxsig] wrote {}  ({grid}×{grid} RGB, {:.1} KB)",
        out.display(),
        bytes as f64 / 1024.0
    );
    println!(
        "        ahash={} dhash={} sha256={}…",
        r.ahash,
        r.dhash,
        &r.sha256[..12]
    );
    Ok(0)
}

pub(super) fn cmd_compare(
    png: &Path,
    sig: &Path,
    out_dir: Option<PathBuf>,
    as_json: bool,
    args: &GateArgs,
) -> Result<u8> {
    if !png.is_file() {
        bail!("PNG not found: {}", png.display());
    }
    let gate = gate::resolve(None, &gate::env_spec(), &args.spec(), None);
    let b = batch::load_baseline(sig)?;
    let j = batch::judge(
        png,
        &batch::Render::read(png)?,
        &b,
        &gate,
        b.image.as_deref(),
    )?;
    let (r, pass) = (&j.compare, j.pass());
    let out_dir = out_dir.unwrap_or_else(|| {
        png.canonicalize()
            .ok()
            .and_then(|p| p.parent().map(Path::to_path_buf))
            .unwrap_or_default()
    });
    let metrics = &j.row["metrics"];
    let stem = io::stem_of(sig);
    let (diff_html, diff_png) = io::write_diff_artifacts(&out_dir, &stem, r, metrics)?;
    let out = compare_json(
        &j.row,
        json!({ "diffHtml": diff_html, "diffPng": diff_png }),
    );

    if as_json {
        println!("{}", serde_json::to_string_pretty(&out)?);
    } else {
        println!(
            "[pxsig] compare {} vs {}",
            io::file_name(png),
            io::file_name(sig)
        );
        for (k, v) in metrics.as_object().unwrap() {
            println!("  {k:<16} {v}");
        }
        if let Some(d) = &r.detail {
            println!(
                "  {:<16} {} kept · {} new edges · max Δ {}",
                "detail", d.changed_tiles, d.new_edge_tiles, d.max_block_delta
            );
        }
        println!(
            "        wrote {stem}.diff.html + {stem}.diff.png in {}",
            out_dir.display()
        );
    }
    if !pass {
        let reasons: Vec<&str> = out["reasons"]
            .as_array()
            .map(|a| a.iter().filter_map(Value::as_str).collect())
            .unwrap_or_default();
        eprintln!("[pxsig] FAIL: {}", reasons.join("; "));
        return Ok(1);
    }
    if !as_json {
        println!("[pxsig] PASS");
    }
    Ok(0)
}

/// What `compare --json` prints of a verdict ([batch::judge]'s row), in this order: `pass`,
/// `metrics`, `reasons`, `artifacts`, then `detail` and `color` when they were measured, then the
/// masks keys, with `note` (every reason, joined) before `masksChanged` or `masksBlocked` when the
/// masks failed the render. `differs`, and `note` on any other row, are for `check`'s rows.
fn compare_json(row: &Value, artifacts: Value) -> Value {
    let masks_failed = row.get("masksChanged").is_some() || row.get("masksBlocked").is_some();
    let mut out = serde_json::Map::new();
    for (k, v) in row.as_object().into_iter().flatten() {
        match k.as_str() {
            "differs" | "note" => continue,
            "detail" | "color" if v.is_null() => continue,
            "masksChanged" | "masksBlocked" if masks_failed && !out.contains_key("note") => {
                out.insert("note".into(), row["note"].clone());
            }
            _ => {}
        }
        out.insert(k.clone(), v.clone());
        if k == "reasons" {
            out.insert("artifacts".into(), artifacts.clone());
        }
    }
    Value::Object(out)
}

// --- batch ---------------------------------------------------------------------------

#[allow(clippy::too_many_arguments)]
pub(super) fn cmd_check(
    b: BatchArgs,
    out_dir: Option<PathBuf>,
    format: &str,
    artifacts: batch::Artifacts,
    cache: Option<PathBuf>,
    history: Option<PathBuf>,
    enforcement: Option<String>,
    history_extra: Option<String>,
    base_png_dir: Option<PathBuf>,
    tolerance: u8,
    env: Option<String>,
    gate: &GateArgs,
) -> Result<u8> {
    if !matches!(format, "human" | "json" | "junit" | "markdown") {
        bail!("unknown check format `{format}` (human | json | junit | markdown)");
    }
    let out_dir = out_dir.unwrap_or_else(|| PathBuf::from(batch::OUT_DIR));
    let res = batch::check(&CheckOpts {
        manifest: b.manifest,
        png_dir: b.png_dir,
        root: b.root.unwrap_or_else(|| PathBuf::from(".")),
        out_dir: Some(out_dir.clone()),
        artifacts,
        only: batch::parse_only(b.only.as_deref())?,
        cache,
        history,
        enforcement: batch::parse_enforcement(enforcement.as_deref())?,
        history_extra: history_extra
            .as_deref()
            .map(crate::react::json_arg)
            .transpose()
            .context("--history-extra")?,
        base_png_dir,
        tolerance,
        cli_gate: gate.spec(),
        env_gate: gate::env_spec(),
        env: batch::parse_env_plan(env.as_deref())?,
    })?;
    let failed = res["summary"]["failed"].as_u64().unwrap_or(0);
    match format {
        "json" => println!("{}", serde_json::to_string_pretty(&res)?),
        "junit" => print!("{}", report::junit(&res)),
        "markdown" => print!("{}", report::markdown(&res, None)),
        _ => {
            for r in res["results"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|r| r["pass"] != json!(true))
            {
                println!(
                    "  FAIL {:<56} {}",
                    r["id"].as_str().unwrap_or(""),
                    r["note"].as_str().unwrap_or("")
                );
            }
            let s = &res["summary"];
            println!(
                "[pxsig] check — {} entries, {failed} failed, {} cached  ({:.1} ms on {} threads)",
                s["stories"],
                s["cached"],
                s["elapsedMs"].as_f64().unwrap_or(0.0),
                s["threads"]
            );
            if artifacts != batch::Artifacts::None {
                println!("[pxsig] gallery: {}", out_dir.join("index.html").display());
            }
        }
    }
    Ok(if failed > 0 { 1 } else { 0 })
}

pub(super) fn cmd_baseline(
    b: BatchArgs,
    no_detail: bool,
    env: Option<String>,
    allow_masks: Option<Option<String>>,
    as_json: bool,
) -> Result<u8> {
    // `--allow-masks` alone: every entry; with ids (or `@file`): those.
    let allow_masks = match allow_masks {
        None => None,
        Some(None) => Some(None),
        Some(Some(ids)) => Some(batch::parse_only(Some(&ids))?),
    };
    let res = batch::baseline(&BaselineOpts {
        manifest: b.manifest,
        png_dir: b.png_dir,
        root: b.root.unwrap_or_else(|| PathBuf::from(".")),
        only: batch::parse_only(b.only.as_deref())?,
        no_detail,
        env: batch::parse_env_plan(env.as_deref())?,
        allow_masks,
    })?;
    let failed = res["summary"]["failed"].as_u64().unwrap_or(0);
    if as_json {
        println!("{}", serde_json::to_string_pretty(&res)?);
    } else {
        for e in res["errors"].as_array().into_iter().flatten() {
            eprintln!("  FAIL {}", e.as_str().unwrap_or(""));
        }
        // Masks changes written under --allow-masks, named: never a silent one.
        for c in res["masksChanged"].as_array().into_iter().flatten() {
            if c["written"] == json!(true) {
                eprintln!(
                    "  MASKS {}: {}",
                    c["id"].as_str().unwrap_or(""),
                    crate::batch::describe_masks(c)
                );
            }
        }
        let s = &res["summary"];
        println!(
            "[pxsig] baseline — {} entries, {failed} failed  ({:.1} ms on {} threads)",
            s["stories"],
            s["elapsedMs"].as_f64().unwrap_or(0.0),
            s["threads"]
        );
    }
    Ok(if failed == 0 { 0 } else { 2 })
}

// --- diff / affected / report / sweep ---------------------------------------------------

/// `sizeOnly: true` when the two sizes are too far apart for a mask and regions (only the counts).
pub fn diff_json(d: &PixelDiff) -> Value {
    let mut v = json!({
        "width": d.width,
        "height": d.height,
        "changed": d.changed,
        "changedPct": if d.width * d.height > 0 { d.changed as f64 * 100.0 / (d.width * d.height) as f64 } else { 0.0 },
        "maxDelta": d.max_delta,
        "regions": d.regions.iter().map(|r| json!({"x": r.x, "y": r.y, "w": r.w, "h": r.h, "px": r.px})).collect::<Vec<_>>(),
    });
    if d.mask.is_none() {
        v["sizeOnly"] = json!(true);
    }
    v
}

/// The changed-pixel mask as a PNG: magenta where changed, transparent elsewhere. Writes nothing
/// when the diff has no mask (sizes too far apart); returns whether it wrote the file.
pub fn write_mask(path: &Path, d: &PixelDiff) -> Result<bool> {
    let Some(mask) = &d.mask else {
        return Ok(false);
    };
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let mut px = vec![0u8; d.width * d.height * 4];
    for (i, m) in mask.iter().enumerate() {
        if *m != 0 {
            px[i * 4..i * 4 + 4].copy_from_slice(&[255, 0, 153, 255]);
        }
    }
    io::encode_png(path, d.width, d.height, &px)?;
    Ok(true)
}

pub(super) fn cmd_diff(
    a: &Path,
    b: &Path,
    tolerance: u8,
    mask: Option<PathBuf>,
    as_json: bool,
) -> Result<u8> {
    let (da, aw, ah) = io::decode_png(a)?;
    let (db, bw, bh) = io::decode_png(b)?;
    let d = pxsig_core::pixel_diff(&da, aw, ah, &db, bw, bh, tolerance);
    if let Some(m) = &mask {
        if !write_mask(m, &d)? {
            eprintln!(
                "[pxsig] diff: no mask written: {aw}×{ah} and {bw}×{bh} differ too much in shape"
            );
        }
    }
    if as_json {
        println!("{}", serde_json::to_string_pretty(&diff_json(&d))?);
    } else {
        println!(
            "[pxsig] diff {}×{} · {} px changed (Δ > {tolerance}) · max Δ {} · {} regions",
            d.width,
            d.height,
            d.changed,
            d.max_delta,
            d.regions.len()
        );
        for r in d.regions.iter().take(10) {
            println!("  {}×{} @ {},{}  ({} px)", r.w, r.h, r.x, r.y, r.px);
        }
    }
    Ok(if d.changed > 0 { 1 } else { 0 })
}

pub(super) fn cmd_affected(
    manifest: &Path,
    root: Option<PathBuf>,
    since: &str,
    files: Option<String>,
    as_json: bool,
) -> Result<u8> {
    let root = root.unwrap_or_else(|| PathBuf::from("."));
    let m = batch::load_manifest(manifest)?;
    let ch = match files {
        Some(f) => {
            affected::changes_from_files(&root, &f.split(',').map(String::from).collect::<Vec<_>>())
        }
        None => affected::changes_since(&root, since)?,
    };
    let res = affected::affected(&root, &m, &ch)?;
    if as_json {
        println!("{}", serde_json::to_string_pretty(&res)?);
    } else {
        println!(
            "[pxsig] affected — {} changed files → {} of {} entries ({})",
            ch.files.len(),
            res["ids"].as_array().map_or(0, Vec::len),
            m.stories.len(),
            res["reason"].as_str().unwrap_or("")
        );
        // Every fail-safe path: each one is a candidate for `affects.ignore` (or a gap to report).
        let fs = res["failSafe"].as_array().cloned().unwrap_or_default();
        for f in fs.iter().take(10) {
            println!(
                "  all: {} ({})",
                f["why"].as_str().unwrap_or(""),
                f["class"].as_str().unwrap_or("")
            );
        }
        if fs.len() > 10 {
            println!("  … {} more in --json", fs.len() - 10);
        }
    }
    Ok(0)
}

pub(super) fn cmd_report(
    input: &Path,
    format: &str,
    link_base: Option<&str>,
    out: Option<PathBuf>,
) -> Result<u8> {
    let v: Value = serde_json::from_str(
        &std::fs::read_to_string(input).with_context(|| format!("reading {}", input.display()))?,
    )?;
    let text = match format {
        "markdown" | "md" => report::markdown(&v, link_base),
        "junit" | "xml" => report::junit(&v),
        other => bail!("unknown report format `{other}` (markdown | junit)"),
    };
    match out {
        Some(p) => std::fs::write(&p, text).with_context(|| format!("writing {}", p.display()))?,
        None => print!("{text}"),
    }
    Ok(0)
}

pub(super) fn cmd_trim(
    dir: &Path,
    only: Option<&str>,
    pad: usize,
    tolerance: u8,
    as_json: bool,
) -> Result<u8> {
    let res = batch::trim(&batch::TrimOpts {
        dir: dir.to_path_buf(),
        only: batch::parse_only(only)?,
        pad,
        tolerance,
    })?;
    if as_json {
        println!("{}", serde_json::to_string_pretty(&res)?);
    } else {
        let (b, a) = (
            res["pixelsBefore"].as_f64().unwrap_or(0.0),
            res["pixelsAfter"].as_f64().unwrap_or(0.0),
        );
        println!(
            "[pxsig] trim — {} of {} renders cropped · {:.0}% of the pixels kept ({:.1} ms)",
            res["trimmed"],
            res["files"],
            if b > 0.0 { a * 100.0 / b } else { 100.0 },
            res["elapsedMs"].as_f64().unwrap_or(0.0)
        );
    }
    Ok(0)
}

pub(super) fn cmd_sweep(input: &Path) -> Result<u8> {
    let inp: sweep::SweepInput =
        serde_json::from_str(&std::fs::read_to_string(input)?).context("sweep input")?;
    println!("{}", serde_json::to_string(&sweep::run(&inp)?)?);
    Ok(0)
}
