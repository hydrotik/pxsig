//! Batch commands over a manifest: `check` and `baseline`.
//!
//! Manifest v2 (`pxsig manifest` writes the entries; the CLI adds the run settings) expands
//! each story into one entry per mode (theme / colorway / viewport / browser)
//! and interaction state. Every entry is keyed by `id` (`<storyId>[__state][@mode]`),
//! the PNG is `<png-dir>/<id>.png`, and the entry may carry its own `grid`,
//! `gate` and `detail`. Unknown fields (story, mode, globals, viewport, ignore…)
//! are for the capture side and are ignored here.

use std::collections::HashSet;
use std::fs;
use std::path::Path;

use anyhow::{anyhow, bail, Context, Result};
use serde::Deserialize;
use serde_json::Value;

use pxsig_core::{Detail, PxsigRecord, SPEC_VERSION};

use crate::gate::GateSpec;

/// The defaults the commands and `pxsig serve` share: the grid's size, the pixel diff's tolerance
/// (`check`, `diff`), `trim`'s padding and tolerance, and where `check` writes its artifacts.
pub const GRID: usize = 64;
pub const TOLERANCE: u8 = 16;
pub const TRIM_PAD: usize = 16;
pub const TRIM_TOLERANCE: u8 = 8;
pub const OUT_DIR: &str = "pxsig-diff";

/// A grid size within the range the spec allows (8 to 256 cells a side).
pub fn clamp_grid(g: usize) -> usize {
    g.clamp(8, 256)
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    #[serde(default)]
    pub grid: Option<usize>,
    /// Write the detail channel into baselines (default true).
    #[serde(default)]
    pub detail: Option<bool>,
    #[serde(default)]
    pub gate: Option<GateSpec>,
    /// Adaptive grid: cells at least this many pixels, capped by `grid` (trimmed
    /// renders of small components would otherwise get pixel-sized cells).
    #[serde(default)]
    pub min_cell_px: Option<usize>,
    #[serde(default)]
    pub src_root: Option<String>,
    /// Path prefixes (repo-relative) whose change affects every story.
    #[serde(default)]
    pub affects_all: Vec<String>,
    /// `affects.ignore`: globs (workspace-relative, or `$repo/…`) whose change selects nothing
    /// when nothing traced claims the path.
    #[serde(default)]
    pub affects_ignore: Vec<String>,
    /// `affects.aliases`: specifier prefix → workspace-relative path, for aliases only a bundler knows.
    #[serde(default)]
    pub affects_aliases: std::collections::BTreeMap<String, String>,
    /// `affects.unresolved`: globs of files whose unresolved imports the owner accepts.
    #[serde(default)]
    pub affects_unresolved: Vec<String>,
    /// Where the store's record files are, so `affected` can select by them (absent: older callers).
    #[serde(default)]
    pub store: Option<StoreInfo>,
    /// The `text` tolerances (`movePx`, `edgePx`, `noisePx`): labels only (`text.rs`).
    #[serde(default)]
    pub text: Option<Value>,
    pub stories: Vec<Entry>,
}

/// The run manifest's `store` key: workspace-relative paths of the store and its record files.
#[derive(Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct StoreInfo {
    pub dir: String,
    #[serde(default)]
    pub a11y: Option<String>,
    #[serde(default)]
    pub approvals: Option<String>,
    #[serde(default)]
    pub a11y_decisions: Option<String>,
    /// Suite name (`""` for the main manifest) → manifest path.
    #[serde(default)]
    pub manifests: std::collections::BTreeMap<String, String>,
    /// The suite this run manifest is for (absent: the main manifest).
    #[serde(default)]
    pub suite: Option<String>,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: String,
    pub sig: String,
    #[serde(default)]
    pub story: Option<String>,
    #[serde(default)]
    pub mode: Option<String>,
    #[serde(default)]
    pub state: Option<String>,
    #[serde(default)]
    pub grid: Option<usize>,
    #[serde(default)]
    pub gate: Option<GateSpec>,
    #[serde(default)]
    pub detail: Option<bool>,
    #[serde(default)]
    pub import_path: Option<String>,
}

pub fn load_manifest(path: &Path) -> Result<Manifest> {
    let raw = fs::read_to_string(path)
        .with_context(|| format!("manifest not found: {}", path.display()))?;
    let m: Manifest = serde_json::from_str(&raw).context("manifest is not valid JSON")?;
    if m.stories.is_empty() {
        bail!("manifest has no stories");
    }
    check_ids(&m)?;
    Ok(m)
}

/// Refuse a manifest with an entry whose id is not one file name (`is_file_name_id`).
pub fn check_ids(m: &Manifest) -> Result<()> {
    match m.stories.iter().find(|e| !is_file_name_id(&e.id)) {
        Some(e) => bail!(
            "manifest entry {:?} has an id that is not a single file name",
            e.id
        ),
        None => Ok(()),
    }
}

/// Whether an entry id is one file name, safe to join into a path as `<id>.png`: not empty, not
/// `.` or `..`, and with no `/`, `\` or control character (U+0000-001F, U+007F-009F), the
/// JS side's `isFileNameId`. A `&str` holds no lone surrogate, which `isFileNameId` also refuses:
/// serde_json refuses one in the manifest (`load_manifest`).
pub fn is_file_name_id(id: &str) -> bool {
    !id.is_empty()
        && id != "."
        && id != ".."
        && !id.chars().any(|c| c == '/' || c == '\\' || c.is_control())
}

/// `--only a,b` or `--only @file` (one id per line, or a JSON array).
pub fn parse_only(spec: Option<&str>) -> Result<Option<HashSet<String>>> {
    let Some(spec) = spec else { return Ok(None) };
    let text = match spec.strip_prefix('@') {
        Some(file) => {
            fs::read_to_string(file).with_context(|| format!("reading --only file {file}"))?
        }
        None => spec.replace(',', "\n"),
    };
    let ids: HashSet<String> = if text.trim_start().starts_with('[') {
        serde_json::from_str::<Vec<String>>(&text)?
            .into_iter()
            .collect()
    } else {
        text.lines()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .collect()
    };
    Ok(Some(ids))
}

pub struct Baseline {
    pub record: PxsigRecord,
    pub grid: usize,
    pub sig: Vec<u8>,
    pub detail: Option<Detail>,
    /// The baseline image, when the baseline is a `.psig` that carries one.
    pub image: Option<Vec<u8>>,
    /// The environment the baseline was rendered in (the header's `env`), when it records one.
    pub env: Option<Value>,
    /// The baseline's text record (its `boxes` section, as stored), when it has one.
    pub boxes: Option<pxsig_core::psig::Section>,
    /// The masks its render had (the header's `masks`, `masks.rs`), when it records them.
    pub masks: Option<Value>,
}

/// The `id` of a header's `env`, when it has one.
pub fn env_id(env: Option<&Value>) -> Option<String> {
    env.and_then(|e| e["id"].as_str()).map(String::from)
}

pub fn load_baseline(sig: &Path) -> Result<Baseline> {
    if !sig.is_file() {
        bail!("baseline signature not found: {}", sig.display());
    }
    let raw = fs::read(sig).with_context(|| format!("reading {}", sig.display()))?;
    baseline_from(&raw, sig)
}

/// A baseline from bytes already read (`sig` names it in errors): the check compares the very
/// bytes whose sha256 its row records (`baselineSha256`).
pub fn baseline_from(raw: &[u8], sig: &Path) -> Result<Baseline> {
    let (record, image, env, boxes, masks) = if pxsig_core::psig::is_psig(raw) {
        let p = pxsig_core::psig::decode(raw).map_err(|e| anyhow!("{}: {e}", sig.display()))?;
        let env = p.header.get("env").filter(|e| e.is_object()).cloned();
        let masks = p.header.get("masks").filter(|m| m.is_object()).cloned();
        let boxes = p.sections.into_iter().find(|s| s.name() == "boxes");
        (p.record, p.image, env, boxes, masks)
    } else {
        let r: PxsigRecord = serde_json::from_slice(raw)
            .map_err(|e| anyhow!("baseline is not valid JSON ({}): {e}", sig.display()))?;
        (r, None, None, None, None)
    };
    if record.version != SPEC_VERSION {
        bail!(
            "spec version mismatch (baseline v{}, tool v{SPEC_VERSION})",
            record.version
        );
    }
    let (grid, base) = record.baseline().map_err(|e| anyhow!(e))?;
    let detail = match &record.detail {
        Some(d) => Some(d.decode().map_err(|e| anyhow!("{}: {e}", sig.display()))?),
        None => None,
    };
    Ok(Baseline {
        record,
        grid,
        sig: base,
        detail,
        image,
        env,
        boxes,
        masks,
    })
}

mod baseline;
mod boxes;
mod check;
mod color;
mod fonts;
mod masks;
mod text;
mod verdict;

pub use baseline::{
    baseline, capture_png, capture_png_policy, capture_settings, grid_for, parse_enforcement,
    parse_env_plan, trim, BaselineOpts, EnvPlan, TrimOpts,
};
pub use check::{check, Artifacts, CheckOpts};
pub use masks::{blocked_reasons as masks_blocked_reasons, describe as describe_masks};
pub use verdict::{judge, Render};

#[cfg(test)]
mod baseline_tests;
#[cfg(test)]
mod check_tests;
#[cfg(test)]
mod masks_limits_tests;
#[cfg(test)]
mod masks_tests;
#[cfg(test)]
mod tests;
