//! `pxsig group` on baselines `pxsig baseline` wrote: the verdict as JSON and as text, and its
//! exit code.
// test-layer: process — the command's input file, output and exit code exist only in a run of the CLI

mod text_corpus;

use serde_json::{json, Value};
use std::fs;
use std::path::Path;
use text_corpus::{pxsig, record, scratch, write_png, Shot};

const ENV: &str = "aaaabbbbccccdddd";
const IDS: [&str; 3] = ["btn@dark-390", "btn@dark-768", "btn@dark-1280"];

/// The label "Total", a dark block standing in for its glyphs; `red`: its colour turns red.
fn shot(red: bool) -> Shot {
    Shot {
        rects: vec![(6, 8, 20, 10, 0)],
        runs: vec![("Total", usize::from(red), vec![[6.0, 8.0, 20.0, 10.0]])],
        red,
        truncated: false,
    }
}

/// Baselines for the three widths, and their renders: the same recolour at each.
fn build(d: &Path) {
    let stories: Vec<Value> = IDS
        .iter()
        .map(|id| json!({ "id": id, "sig": format!("store/{id}.psig") }))
        .collect();
    fs::write(d.join("m.json"), json!({ "stories": stories }).to_string()).unwrap();
    let by_id: serde_json::Map<String, Value> =
        IDS.iter().map(|id| (id.to_string(), json!(ENV))).collect();
    let plan = json!({ "envs": { ENV: { "v": 1, "id": ENV } }, "byId": by_id });
    fs::write(d.join("env.json"), plan.to_string()).unwrap();
    for id in IDS {
        for (dir, red) in [("base", false), ("cur", true)] {
            write_png(&d.join(format!("{dir}/{id}.png")), &shot(red));
            fs::write(
                d.join(format!("{dir}/{id}.boxes.json")),
                record(&shot(red)).to_string(),
            )
            .unwrap();
        }
    }
    let args = [
        "baseline",
        "--manifest",
        "m.json",
        "--png-dir",
        "base",
        "--root",
        ".",
        "--env",
        "@env.json",
        "--json",
    ];
    let out = pxsig(d, &args);
    assert!(
        out.status.success(),
        "baseline: {}",
        String::from_utf8_lossy(&out.stderr)
    );
}

/// The group's input, with each member's state.
fn input(d: &Path, states: [&str; 3]) {
    let members: Vec<Value> = IDS
        .iter()
        .zip(states)
        .map(|(id, state)| {
            let label = id.rsplit('-').next().unwrap();
            json!({ "label": label, "state": state, "sig": format!("store/{id}.psig"),
                "png": format!("cur/{id}.png"), "env": ENV })
        })
        .collect();
    fs::write(
        d.join("group.json"),
        json!({ "members": members }).to_string(),
    )
    .unwrap();
}

fn group(d: &Path, json: bool) -> (i32, String) {
    let mut args = vec!["group", "--input", "group.json"];
    if json {
        args.push("--json");
    }
    let out = pxsig(d, &args);
    assert!(
        out.stderr.is_empty(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    (
        out.status.code().unwrap_or(-1),
        String::from_utf8(out.stdout).unwrap(),
    )
}

#[test]
fn the_same_recolour_at_every_width_is_the_same_change() {
    let d = scratch("group-same");
    build(&d);
    input(&d, ["changed"; 3]);
    let (code, out) = group(&d, true);
    let v: Value = serde_json::from_str(&out).unwrap();
    assert_eq!(code, 0);
    assert_eq!(
        (v["verdict"].as_str(), v["confidence"].as_str()),
        (Some("same"), Some("high")),
        "{v}"
    );
    assert_eq!(v["common"]["kind"], "colour");
    assert_eq!(v["common"]["colours"][0]["from"], "#000000");
    assert_eq!(v["common"]["colours"][0]["to"], "#C80000");
    // The label's colour changed: a restyle, the same at every width.
    assert_eq!(v["common"]["text"][0]["kind"], "restyled");
    let labels: Vec<&String> = v["members"].as_object().unwrap().keys().collect();
    assert_eq!(labels, ["390", "768", "1280"]);
    let (_, text) = group(&d, false);
    assert!(
        text.starts_with("Same change at 390, 768 and 1280: \"Total\" restyled (color)\n"),
        "{text}"
    );
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn a_width_that_passed_is_different_and_the_exit_code_stays_0() {
    let d = scratch("group-passed");
    build(&d);
    input(&d, ["changed", "unchanged", "changed"]);
    let (code, out) = group(&d, true);
    let v: Value = serde_json::from_str(&out).unwrap();
    assert_eq!(code, 0);
    assert_eq!(v["verdict"], "different");
    assert_eq!(v["openOn"], "390");
    assert_eq!(v["say"], "Changed at 390 and 1280 only; 768 unchanged");
    let (_, text) = group(&d, false);
    assert!(text.contains("     768  unchanged: unchanged\n"), "{text}");
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn input_that_is_not_a_group_is_a_usage_error() {
    let d = scratch("group-bad");
    fs::write(d.join("group.json"), "{}").unwrap();
    let out = pxsig(&d, &["group", "--input", "group.json"]);
    assert_eq!(out.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&out.stderr).contains("missing array param `members`"));
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn a_text_record_that_does_not_read_is_named_as_the_reason() {
    let d = scratch("group-bad-record");
    build(&d);
    fs::write(d.join(format!("cur/{}.boxes.json", IDS[1])), "{").unwrap();
    input(&d, ["changed"; 3]);
    let (code, out) = group(&d, true);
    let v: Value = serde_json::from_str(&out).unwrap();
    assert_eq!(code, 0);
    assert_eq!(v["verdict"], "unsure");
    let why = v["unsure"].as_str().unwrap();
    assert!(
        why.starts_with("no text record at 768: a text record does not read"),
        "{why}"
    );
    let _ = fs::remove_dir_all(&d);
}
