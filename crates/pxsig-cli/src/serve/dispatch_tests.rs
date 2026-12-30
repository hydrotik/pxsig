//! `pxsig serve`'s methods through `dispatch`, as the dashboard server and the addon call them:
//! capture, diff, trim, check and affected; plus the errors a bad param or a removed method gives.

use super::*;
use crate::test_fixtures::{png, scratch};
use std::fs;
use std::path::Path;

fn p(d: &Path, rel: &str) -> String {
    d.join(rel).to_string_lossy().into_owned()
}

#[test]
fn ping_names_the_engine() {
    let r = dispatch("ping", &json!({})).unwrap();
    assert_eq!(r["pong"], true);
    assert_eq!(r["version"], env!("CARGO_PKG_VERSION"));
    assert!(r["threads"].as_u64().unwrap() >= 1);
}

#[test]
fn capture_clamps_the_grid_and_writes_the_detail_channel() {
    let d = scratch("capture", &["png"]);
    png(&d.join("png/a.png"), 10);
    let c = dispatch(
        "capture",
        &json!({ "png": p(&d, "png/a.png"), "out": p(&d, "a.psig"), "grid": 4, "env": { "os": "test" } }),
    )
    .unwrap();
    // The grid is clamped to 8..=256; the detail channel is on by default.
    assert_eq!(c["grid"], 8);
    assert_eq!(c["detail"], true);
    assert_eq!(c["sha256"].as_str().unwrap().len(), 64);
    assert!(d.join("a.psig").is_file());
}

#[test]
fn compare_is_no_longer_a_method() {
    // One render against one baseline is the `compare` command; `check` takes a manifest.
    let d = scratch("no-compare", &["png"]);
    png(&d.join("png/a.png"), 10);
    let e = dispatch(
        "compare",
        &json!({ "png": p(&d, "png/a.png"), "sig": p(&d, "a.psig") }),
    )
    .unwrap_err();
    assert_eq!(format!("{e:#}"), "unknown method `compare`");
}

#[test]
fn a_gate_that_is_not_a_gate_is_an_error() {
    let d = scratch("gate", &["png"]);
    let e = dispatch(
        "check",
        &json!({ "manifest": p(&d, "m.json"), "pngDir": p(&d, "png"), "gate": { "threshold": "high" } }),
    )
    .unwrap_err();
    assert!(format!("{e:#}").contains("expected f64"), "{e:#}");
}

#[test]
fn diff_counts_changed_pixels_and_writes_the_mask() {
    let d = scratch("diff", &["png"]);
    png(&d.join("png/a.png"), 10);
    png(&d.join("png/b.png"), 220);
    let none = dispatch(
        "diff",
        &json!({ "a": p(&d, "png/a.png"), "b": p(&d, "png/a.png") }),
    )
    .unwrap();
    assert_eq!(none["changed"], 0);
    let all = dispatch(
        "diff",
        &json!({ "a": p(&d, "png/a.png"), "b": p(&d, "png/b.png"), "mask": p(&d, "mask.png") }),
    )
    .unwrap();
    assert_eq!(all["changed"], 32 * 32);
    assert_eq!(all["width"], 32);
    assert!(d.join("mask.png").is_file());
}

#[test]
fn diff_of_two_shapes_far_apart_counts_without_a_mask() {
    let d = scratch("diff-shapes", &["png"]);
    let px = vec![200u8; 400 * 4];
    io::encode_png(&d.join("png/wide.png"), 400, 1, &px).unwrap();
    io::encode_png(&d.join("png/tall.png"), 1, 400, &px).unwrap();
    let v = dispatch(
        "diff",
        &json!({ "a": p(&d, "png/wide.png"), "b": p(&d, "png/tall.png"), "mask": p(&d, "mask.png") }),
    )
    .unwrap();
    assert_eq!(v["sizeOnly"], true, "{v}");
    assert_eq!(v["changed"], 400 * 400 - 1);
    assert_eq!(v["regions"], json!([]));
    assert!(!d.join("mask.png").exists());
}

#[test]
fn check_through_the_engine() {
    let d = scratch("batch", &["png"]);
    png(&d.join("png/a.png"), 10);
    png(&d.join("png/b.png"), 20);
    fs::write(
        d.join("m.json"),
        json!({ "stories": [{ "id": "a", "sig": "s/a.psig" }, { "id": "b", "sig": "s/b.psig" }] })
            .to_string(),
    )
    .unwrap();
    let common = json!({ "manifest": p(&d, "m.json"), "pngDir": p(&d, "png"), "root": p(&d, "") });
    let b = batch::baseline(&batch::BaselineOpts {
        manifest: d.join("m.json"),
        png_dir: d.join("png"),
        root: d.clone(),
        only: None,
        no_detail: false,
        env: None,
        allow_masks: None,
    })
    .unwrap();
    assert_eq!(b["summary"]["failed"], 0, "{b}");
    assert!(d.join("s/a.psig").is_file() && d.join("s/b.psig").is_file());

    let mut only_a = common.clone();
    only_a["only"] = json!(["a"]);
    only_a["artifacts"] = json!("none");
    let c = dispatch("check", &only_a).unwrap();
    assert_eq!(c["summary"]["failed"], 0, "{c}");
    assert_eq!(c["results"].as_array().unwrap().len(), 1, "only: one entry");

    let mut bad = common.clone();
    bad["artifacts"] = json!("some");
    let e = dispatch("check", &bad).unwrap_err();
    assert!(format!("{e:#}").contains("all | failed | none"), "{e:#}");
}

#[test]
fn trim_reports_what_it_read() {
    let d = scratch("trim", &["png"]);
    png(&d.join("png/a.png"), 10);
    let r = dispatch("trim", &json!({ "dir": p(&d, "png") })).unwrap();
    assert_eq!(r["files"], 1, "{r}");
}

#[test]
fn affected_takes_a_file_list_without_git() {
    let d = scratch("affected", &["png"]);
    fs::write(
        d.join("m.json"),
        json!({ "stories": [{ "id": "a", "sig": "s/a.psig", "importPath": "./src/A.stories.tsx" }] })
            .to_string(),
    )
    .unwrap();
    let r = dispatch(
        "affected",
        &json!({ "root": p(&d, ""), "manifest": p(&d, "m.json"), "files": ["notes.txt"] }),
    )
    .unwrap();
    assert!(r["ids"].is_array(), "{r}");
    assert!(r["reason"].is_string(), "{r}");
}

#[test]
fn capture_stores_the_text_record_it_is_given_and_none_without_one() {
    let d = scratch("boxes", &["png"]);
    png(&d.join("png/a.png"), 10);
    let rec = json!({ "v": 1, "runs": [{ "path": "0/#0", "s": "1 ", "st": 0, "boxes": [] }] });
    fs::write(d.join("png/a.boxes.json"), rec.to_string()).unwrap();
    let with = json!({ "png": p(&d, "png/a.png"), "out": p(&d, "a.psig"), "boxes": p(&d, "png/a.boxes.json") });
    dispatch("capture", &with).unwrap();
    let a = pxsig_core::psig::decode(&fs::read(d.join("a.psig")).unwrap()).unwrap();
    assert_eq!(a.sections.len(), 1);
    assert_eq!(a.sections[0].meta["runs"], json!(1));
    // Without `boxes`, the file beside the render is not read: the caller decides.
    dispatch(
        "capture",
        &json!({ "png": p(&d, "png/a.png"), "out": p(&d, "b.psig") }),
    )
    .unwrap();
    let b = pxsig_core::psig::decode(&fs::read(d.join("b.psig")).unwrap()).unwrap();
    assert!(b.sections.is_empty());
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn a_number_param_out_of_range_is_refused_as_the_command_line_refuses_it() {
    // `pxsig diff --tolerance 300` is refused; through the server too, never wrapped to 44.
    let d = scratch("params", &["png"]);
    png(&d.join("png/a.png"), 10);
    let a = p(&d, "png/a.png");
    let e = dispatch("diff", &json!({ "a": a, "b": a, "tolerance": 300 })).unwrap_err();
    assert_eq!(
        format!("{e:#}"),
        "invalid value 300 for `tolerance`: not a whole number that fits u8"
    );
    for bad in [json!(-1), json!(1.5), json!("16")] {
        assert!(dispatch("diff", &json!({ "a": a, "b": a, "tolerance": bad })).is_err());
    }
    assert!(dispatch("trim", &json!({ "dir": p(&d, "png"), "tolerance": 256 })).is_err());
    assert!(dispatch(
        "check",
        &json!({ "manifest": p(&d, "m.json"), "pngDir": p(&d, "png"), "tolerance": 300 })
    )
    .is_err());
    // In range, and absent (the command line's default), it is taken.
    assert_eq!(
        dispatch("diff", &json!({ "a": a, "b": a, "tolerance": 255 })).unwrap()["changed"],
        0
    );
    assert_eq!(
        dispatch("diff", &json!({ "a": a, "b": a })).unwrap()["changed"],
        0
    );
}
