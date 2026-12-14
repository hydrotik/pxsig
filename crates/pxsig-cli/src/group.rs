//! `pxsig group`: the "same change?" verdict on a group of entries (a story's widths), from
//! `pxsig_core::same`. The input, a JSON file (the command) or the `group` method's params:
//!
//! ```json
//! { "members": [{ "label": "390", "state": "changed", "sig": "s/a@390.psig", "png": "r/a@390.png",
//!                 "env": "<env id>" }],
//!   "tolerance": 16, "movePx": 0.5, "root": "." }
//! ```
//!
//! Members are in the group's order (for widths, the configured order). `state` is the row's:
//! `changed` (it failed), `unchanged` (it passed); any other is a member with nothing to compare. A
//! changed member is described from its baseline's image, text record (`boxes`) and masks, and the
//! render's PNG with `<id>.boxes.json` and `<id>.masks.json` beside it. As in `check`, the text
//! records are used only when `env` is the baseline's environment. `sig` and `png` are relative to
//! `root` (default: the working directory). The verdict informs and never decides: the exit code is
//! 0 whatever it says.

use std::path::{Path, PathBuf};

use anyhow::{anyhow, bail, Context, Result};
use pxsig_core::same::{self, Description, GroupMember, MaskRect, Member, Params, State};
use pxsig_core::text::Record;
use rayon::prelude::*;
use serde_json::Value;

use crate::batch;
use crate::io;

/// The mask boxes a masks record (a header's `masks`, or a render's, `masks::record`) lists.
fn mask_rects(v: Option<&Value>) -> Vec<MaskRect> {
    let list = v
        .and_then(|v| v["masks"].as_array())
        .cloned()
        .unwrap_or_default();
    list.iter()
        .filter_map(|m| m["rects"].as_array().cloned())
        .flatten()
        .filter_map(|r| {
            let n: Vec<u32> = r
                .as_array()?
                .iter()
                .filter_map(|x| x.as_f64().map(|f| f.max(0.0).round() as u32))
                .collect();
            (n.len() == 4).then(|| [n[0], n[1], n[2], n[3]])
        })
        .collect()
}

/// A changed member, described; or why it cannot be (named by file name, never a full path).
fn describe(
    root: &Path,
    m: &Value,
    p: &Params,
) -> Result<(Description, Option<String>, Option<String>), String> {
    let path = |k: &str| {
        m[k].as_str()
            .map(|s| root.join(s))
            .ok_or(format!("no `{k}`"))
    };
    let (sig, png) = (path("sig")?, path("png")?);
    let b =
        batch::load_baseline(&sig).map_err(|_| format!("no baseline ({})", io::file_name(&sig)))?;
    let Some(image) = &b.image else {
        return Err("the baseline has no image".into());
    };
    let (bd, bw, bh) = io::decode_png_bytes(image, Path::new("baseline image"))
        .map_err(|_| "the baseline image does not decode".to_string())?;
    let (cd, cw, ch) =
        io::decode_png(&png).map_err(|_| format!("no render ({})", io::file_name(&png)))?;
    let env = m["env"]
        .as_str()
        .filter(|e| Some(*e) == batch::env_id(b.env.as_ref()).as_deref());
    let cur_file = batch::boxes_beside(&png);
    let note = if cur_file.is_none() {
        Some("text capture was off")
    } else if b.boxes.is_none() {
        Some("the baseline has no text record")
    } else if env.is_none() {
        Some("the render's environment is not the baseline's, or is unknown")
    } else {
        None
    };
    let (base_rec, cur_rec, note) = match (note, &b.boxes, cur_file) {
        (None, Some(sec), Some(f)) => {
            let a = sec.data().and_then(|d| Record::parse(&d));
            let c = std::fs::read(&f)
                .map_err(|e| e.to_string())
                .and_then(|d| Record::parse(&d));
            match (a, c) {
                (Ok(a), Ok(c)) => (Some(a), Some(c), None),
                // Both or neither: one record alone describes nothing, and says why.
                _ => (None, None, Some("a text record does not read")),
            }
        }
        _ => (None, None, note),
    };
    let cur_masks = batch::masks_record(&png).map_err(|e| format!("{e:#}"))?;
    let mut rects = mask_rects(b.masks.as_ref());
    rects.extend(mask_rects(cur_masks.as_ref()));
    let member = Member {
        base: (&bd, bw, bh),
        cur: (&cd, cw, ch),
        base_record: base_rec.as_ref(),
        cur_record: cur_rec.as_ref(),
        masks: &rects,
    };
    Ok((
        same::describe(&member, p),
        env.map(String::from),
        note.map(String::from),
    ))
}

/// The verdict on the group `input` describes (see the module's comment), as JSON.
pub fn verdict(input: &Value) -> Result<Value> {
    let list = input["members"]
        .as_array()
        .filter(|l| !l.is_empty())
        .ok_or_else(|| anyhow!("missing array param `members`"))?;
    let root = PathBuf::from(input["root"].as_str().unwrap_or("."));
    let p = Params {
        tolerance: input["tolerance"].as_u64().unwrap_or(16).min(255) as u8,
        move_px: input["movePx"]
            .as_f64()
            .filter(|v| v.is_finite() && *v >= 0.0)
            .unwrap_or(Params::default().move_px),
    };
    let members: Vec<GroupMember> = list
        .par_iter()
        .map(|m| {
            let label = match &m["label"] {
                Value::String(s) => s.clone(),
                Value::Number(n) => n.to_string(),
                _ => bail!("each member needs a `label`"),
            };
            let blank = |state| GroupMember {
                label: label.clone(),
                state,
                env: m["env"].as_str().map(String::from),
                note: None,
            };
            Ok(match m["state"].as_str() {
                Some("unchanged") => blank(State::Unchanged),
                Some("changed") => match describe(&root, m, &p) {
                    Ok((d, env, note)) => GroupMember {
                        env,
                        note,
                        ..blank(State::Changed(Box::new(d)))
                    },
                    Err(why) => blank(State::Missing(why)),
                },
                other => blank(State::Missing(format!(
                    "its state is {}",
                    other.unwrap_or("not given")
                ))),
            })
        })
        .collect::<Result<_>>()?;
    Ok(serde_json::to_value(same::verdict(&members))?)
}

/// `pxsig group --input <json> [--json]`.
pub fn cmd_group(input: &Path, json: bool) -> Result<u8> {
    let raw = std::fs::read(input).with_context(|| format!("reading {}", io::file_name(input)))?;
    let v: Value = serde_json::from_slice(&raw)
        .with_context(|| format!("{} is not JSON", io::file_name(input)))?;
    let out = verdict(&v)?;
    if json {
        println!("{out}");
        return Ok(0);
    }
    println!("{}", out["say"].as_str().unwrap_or(""));
    if let Some(m) = out["members"].as_object() {
        for (label, o) in m {
            let state = o["state"].as_str().unwrap_or("");
            let say = o["say"]
                .as_str()
                .map(|s| format!(": {s}"))
                .unwrap_or_default();
            println!("  {label:>6}  {state}{say}");
        }
    }
    Ok(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn mask_rects_reads_every_masks_boxes() {
        let v = json!({ "v": 1, "masks": [{ "rects": [[0, 0, 10, 10.4], [5, 5, 6]] },
            { "rects": [[1, 2, 3, 4]] }, { "selector": "x" }] });
        assert_eq!(mask_rects(Some(&v)), vec![[0, 0, 10, 10], [1, 2, 3, 4]]);
        assert!(mask_rects(None).is_empty());
    }

    #[test]
    fn a_member_with_nothing_to_compare_is_unsure_and_named_without_its_folder() {
        let v = verdict(&json!({ "members": [
            { "label": 390, "state": "changed", "sig": "nowhere/a.psig", "png": "nowhere/a.png" },
            { "label": "768", "state": "new" }] }))
        .unwrap();
        assert_eq!(v["verdict"], "unsure");
        assert_eq!(
            v["unsure"],
            "nothing to compare at 390: no baseline (a.psig); nothing to compare at 768: its state is new"
        );
        assert!(verdict(&json!({ "members": [] })).is_err());
        assert!(verdict(&json!({ "members": [{ "state": "unchanged" }] })).is_err());
    }
}
