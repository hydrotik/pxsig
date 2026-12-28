//! `check`: a manifest that does not load, an entry without a baseline or a render, a corrupt
//! baseline, the content cache and the history line.

use super::tests::{scratch, write_png};
use super::*;
use crate::io;
use serde_json::json;

fn opts(d: &Path) -> CheckOpts {
    CheckOpts {
        manifest: d.join("m.json"),
        png_dir: d.join("png"),
        root: d.to_path_buf(),
        out_dir: None,
        artifacts: Artifacts::None,
        only: None,
        cache: None,
        history: None,
        enforcement: None,
        history_extra: None,
        base_png_dir: None,
        tolerance: 16,
        cli_gate: GateSpec::default(),
        env_gate: GateSpec::default(),
        env: None,
    }
}

/// Renders and baselines for `ids` (shade 10), and a manifest listing `ids` then `extra`.
fn store(d: &Path, ids: &[&str], extra: &[&str]) {
    let stories: Vec<Value> = ids
        .iter()
        .chain(extra)
        .map(|id| json!({ "id": id, "sig": format!("s/{id}.psig") }))
        .collect();
    fs::write(d.join("m.json"), json!({ "stories": stories }).to_string()).unwrap();
    for id in ids {
        write_png(&d.join(format!("png/{id}.png")), 10);
        super::capture_png(
            &d.join(format!("png/{id}.png")),
            &d.join(format!("s/{id}.psig")),
            16,
            true,
            None,
            None,
        )
        .unwrap();
    }
}

fn row(res: &Value, id: &str) -> Value {
    res["results"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == json!(id))
        .unwrap_or_else(|| panic!("no row {id}"))
        .clone()
}

#[test]
fn a_manifest_that_does_not_load_is_an_error_not_a_run() {
    let d = scratch("check-manifest");
    let err = |o: &CheckOpts| format!("{:#}", check(o).err().unwrap());
    assert!(err(&opts(&d)).starts_with("manifest not found: "));
    fs::write(d.join("m.json"), "{ not json").unwrap();
    assert!(err(&opts(&d)).starts_with("manifest is not valid JSON"));
    fs::write(d.join("m.json"), r#"{ "stories": [{ "id": "a" }] }"#).unwrap();
    assert!(
        err(&opts(&d)).starts_with("manifest is not valid JSON"),
        "an entry without its sig"
    );
    fs::write(d.join("m.json"), r#"{ "stories": [] }"#).unwrap();
    let h = d.join("history.ndjson");
    let o = CheckOpts {
        history: Some(h.clone()),
        ..opts(&d)
    };
    assert_eq!(err(&o), "manifest has no stories");
    assert!(!h.exists(), "no history line for a run that did not happen");
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn an_entry_without_a_baseline_or_a_render_fails_with_why() {
    let d = scratch("check-missing");
    store(&d, &["ok", "no-render"], &["no-base"]);
    fs::remove_file(d.join("png/no-render.png")).unwrap();
    let res = check(&opts(&d)).unwrap();
    assert_eq!(res["summary"]["stories"], json!(3));
    assert_eq!(res["summary"]["failed"], json!(2));
    assert_eq!(row(&res, "ok")["pass"], json!(true));
    let nb = row(&res, "no-base");
    assert_eq!(nb["pass"], json!(false));
    assert_eq!(
        nb["error"],
        json!("no baseline sig (run baseline first): s/no-base.psig")
    );
    assert_eq!(nb["note"], nb["error"]);
    // The kind of row, for a reader: never the words.
    assert_eq!(nb["code"], json!(super::check::NO_BASELINE));
    assert_eq!(nb["code"], json!("no-baseline"));
    let nr = row(&res, "no-render");
    assert_eq!(nr["pass"], json!(false));
    assert!(
        nr["error"].as_str().unwrap().starts_with("PNG not found: "),
        "{nr}"
    );
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn a_corrupt_baseline_is_an_error_row() {
    let d = scratch("check-corrupt");
    store(&d, &["a", "b"], &[]);
    fs::write(d.join("s/a.psig"), b"{ not a baseline").unwrap();
    let res = check(&opts(&d)).unwrap();
    let a = row(&res, "a");
    assert_eq!(a["pass"], json!(false));
    assert!(
        a["error"]
            .as_str()
            .unwrap()
            .starts_with("baseline is not valid JSON ("),
        "{a}"
    );
    assert_eq!(row(&res, "b")["pass"], json!(true), "the others still run");
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn a_changed_render_fails_and_carries_its_pixel_diff() {
    let d = scratch("check-changed");
    store(&d, &["a"], &[]);
    write_png(&d.join("png/a.png"), 250);
    let r = row(&check(&opts(&d)).unwrap(), "a");
    assert_eq!(r["pass"], json!(false));
    assert!(r["error"].is_null(), "a change, not an error");
    assert!(!r["reasons"].as_array().unwrap().is_empty());
    assert_eq!(
        r["note"],
        json!(r["reasons"]
            .as_array()
            .unwrap()
            .iter()
            .map(|x| x.as_str().unwrap())
            .collect::<Vec<_>>()
            .join("; "))
    );
    assert_eq!(
        r["pixels"]["width"],
        json!(32),
        "from the image inside the .psig"
    );
    assert!(r["pixels"]["changed"].as_u64().unwrap() > 0);
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn a_render_of_a_far_other_shape_fails_with_counts_and_no_regions() {
    let d = scratch("check-shape");
    store(&d, &["a"], &[]);
    // 1×1000 against the 32×32 baseline: 32×1000 together, more than 4 × 1024.
    io::encode_png(&d.join("png/a.png"), 1, 1000, &[10u8; 4000]).unwrap();
    let r = row(&check(&opts(&d)).unwrap(), "a");
    assert_eq!(r["pass"], json!(false), "{r}");
    assert_eq!(r["pixels"]["sizeOnly"], json!(true));
    assert_eq!(
        (r["pixels"]["width"].clone(), r["pixels"]["height"].clone()),
        (json!(32), json!(1000))
    );
    assert_eq!(r["pixels"]["regionCount"], json!(0));
    assert!(r["pixels"]["changed"].as_u64().unwrap() >= 32 * 1000 - 32);
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn the_cache_answers_a_repeat_and_history_appends_one_line_per_run() {
    let d = scratch("check-cache");
    store(&d, &["a", "b"], &[]);
    write_png(&d.join("png/b.png"), 250);
    let h = d.join("h/history.ndjson");
    let o = CheckOpts {
        cache: Some(d.join("cache")),
        history: Some(h.clone()),
        enforcement: Some(json!({ "gates": ["visual"], "a11yNew": 0 })),
        ..opts(&d)
    };
    let first = check(&o).unwrap();
    assert_eq!(first["summary"]["cached"], json!(0));
    let second = check(&o).unwrap();
    assert_eq!(second["summary"]["cached"], json!(2));
    assert_eq!(row(&second, "a")["pass"], json!(true));
    assert_eq!(row(&second, "b")["pass"], json!(false), "a cached failure");
    assert_eq!(row(&first, "a")["render"], row(&second, "a")["render"]);
    let lines: Vec<Value> = fs::read_to_string(&h)
        .unwrap()
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    assert_eq!(lines.len(), 2);
    assert_eq!(lines[1]["summary"]["failed"], json!(1));
    assert_eq!(lines[1]["rows"]["a"][0], json!(1));
    assert_eq!(lines[1]["rows"]["b"][0], json!(0));
    assert_eq!(lines[1]["enforcement"], json!(["visual"]));
    assert_eq!(lines[1]["wouldFail"], json!(true));
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn a_runtime_error_alone_makes_the_history_line_would_fail() {
    let d = scratch("check-history-runtime");
    store(&d, &["a"], &[]);
    let h = d.join("history.ndjson");
    for (n, would) in [(0, false), (1, true)] {
        let o = CheckOpts {
            history: Some(h.clone()),
            // As check/compare.mjs writes it: each gate's setting for the run.
            enforcement: Some(json!({
                "gates": { "visual": "enforce", "a11y": "enforce", "runtime": "warn" },
                "a11yNew": 0,
                "runtimeErrors": n
            })),
            ..opts(&d)
        };
        let out = check(&o).unwrap();
        assert_eq!(out["summary"]["failed"], json!(0), "the pixels pass");
        let last: Value =
            serde_json::from_str(fs::read_to_string(&h).unwrap().lines().last().unwrap()).unwrap();
        assert_eq!(last["wouldFail"], json!(would), "runtimeErrors {n}");
    }
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn history_extra_adds_its_keys_and_never_replaces_the_lines_own() {
    let d = scratch("check-history-extra");
    store(&d, &["a"], &[]);
    let h = d.join("history.ndjson");
    let o = CheckOpts {
        history: Some(h.clone()),
        history_extra: Some(json!({
            "react": { "alerts": 2, "newBailouts": 1, "renderAlerts": 0 },
            "summary": "not this"
        })),
        ..opts(&d)
    };
    check(&o).unwrap();
    check(&CheckOpts {
        history_extra: None,
        ..o
    })
    .unwrap();
    let lines: Vec<Value> = fs::read_to_string(&h)
        .unwrap()
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    assert_eq!(
        lines[0]["react"],
        json!({ "alerts": 2, "newBailouts": 1, "renderAlerts": 0 })
    );
    assert!(
        lines[0]["summary"].is_object(),
        "the line's own summary stays"
    );
    assert!(
        lines[1].get("react").is_none(),
        "absent: the line has no react key"
    );
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn only_checks_the_selected_entries() {
    let d = scratch("check-only");
    store(&d, &["a", "b"], &["c"]);
    let o = CheckOpts {
        only: Some(["a".to_string()].into_iter().collect()),
        ..opts(&d)
    };
    let res = check(&o).unwrap();
    assert_eq!(res["summary"]["stories"], json!(1));
    assert_eq!(row(&res, "a")["pass"], json!(true));
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn the_gallery_links_each_page_by_its_stem_and_the_pages_escape_it() {
    let d = scratch("check-gallery");
    store(&d, &["a--b__hover@dark", "a&b'c"], &["missing"]);
    let out = d.join("out");
    let o = CheckOpts {
        out_dir: Some(out.clone()),
        artifacts: Artifacts::All,
        ..opts(&d)
    };
    check(&o).unwrap();
    let index = fs::read_to_string(out.join("index.html")).unwrap();
    let hrefs: Vec<&str> = index
        .split("href=\"")
        .skip(1)
        .map(|h| &h[..h.find('"').unwrap()])
        .collect();
    // An entry with no page (no baseline here) gets no link.
    assert_eq!(
        hrefs,
        ["a--b__hover%40dark.diff.html", "a%26b%27c.diff.html"],
        "{index}"
    );
    assert!(out.join("a--b__hover@dark.diff.html").is_file());
    assert!(index.contains("<td>a&amp;b&#39;c</td>"), "{index}");
    let page = fs::read_to_string(out.join("a&b'c.diff.html")).unwrap();
    assert!(
        page.contains("<title>a&amp;b&#39;c pixel diff</title>"),
        "{page}"
    );
    assert!(page.contains("<h1>a&amp;b&#39;c — "), "{page}");
    for kind in ["baseline", "current", "diff"] {
        let img = format!(r#"<img src="a%26b%27c.{kind}.png">"#);
        assert!(page.contains(&img), "{page}");
    }
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn the_gallery_writes_ids_and_notes_as_text() {
    let d = scratch("check-gallery-text");
    let hostile = r#"x"><script>alert("&")</script>"#;
    let row =
        json!({ "id": hostile, "pass": false, "note": format!("mask on a container: {hostile}") });
    io::write_gallery(&d, &[(&row, "no-page".to_string())]).unwrap();
    let html = fs::read_to_string(d.join("index.html")).unwrap();
    assert!(!html.contains("<script>"), "{html}");
    let text = "x&quot;&gt;&lt;script&gt;alert(&quot;&amp;&quot;)&lt;/script&gt;";
    assert!(html.contains(&format!("<td>{text}</td>")), "{html}");
    assert!(
        html.contains(&format!("<td>mask on a container: {text}</td>")),
        "{html}"
    );
    assert_eq!(io::url_segment("a-b_c.d~e"), "a-b_c.d~e");
    assert_eq!(
        io::url_segment("a@b c/\"#%é"),
        "a%40b%20c%2F%22%23%25%C3%A9"
    );
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn artifacts_parse_and_reject_an_unknown_value() {
    assert_eq!(Artifacts::parse("all").unwrap(), Artifacts::All);
    assert_eq!(Artifacts::parse("failed").unwrap(), Artifacts::Failed);
    assert_eq!(Artifacts::parse("none").unwrap(), Artifacts::None);
    assert_eq!(
        Artifacts::parse("some").err().unwrap().to_string(),
        "--artifacts must be all | failed | none (got some)"
    );
}

// Mask audit follow-up: two engine builds of one version (a pull request's, main's) shared the
// cache, so one reused the other's verdicts. The key now carries the engine's build.
#[test]
fn the_cache_key_names_the_engine_build() {
    use super::check::{cache_key, engine_id};
    let gate = json!({});
    let a = cache_key("build-a", b"png", b"sig", &gate, b"");
    assert_ne!(
        a,
        cache_key("build-b", b"png", b"sig", &gate, b""),
        "another build, another key"
    );
    assert_eq!(a, cache_key("build-a", b"png", b"sig", &gate, b""));
    let id = engine_id();
    assert!(
        id.len() == 64 && id.bytes().all(|c| c.is_ascii_hexdigit()),
        "{id}"
    );
}

#[test]
fn the_cache_sees_the_base_render_a_baseline_without_an_image_is_diffed_with() {
    // A `.pxsig.json` baseline holds no image: a failing row's `pixels` come from
    // `<base-png-dir>/<id>.png`, so another base render is another key.
    let d = scratch("check-base-png");
    fs::write(
        d.join("m.json"),
        json!({ "stories": [{ "id": "a", "sig": "s/a.pxsig.json" }] }).to_string(),
    )
    .unwrap();
    write_png(&d.join("png/a.png"), 10);
    super::capture_png(
        &d.join("png/a.png"),
        &d.join("s/a.pxsig.json"),
        16,
        false,
        None,
        None,
    )
    .unwrap();
    write_png(&d.join("png/a.png"), 250);
    fs::create_dir_all(d.join("base")).unwrap();
    write_png(&d.join("base/a.png"), 10);
    let o = CheckOpts {
        cache: Some(d.join("cache")),
        base_png_dir: Some(d.join("base")),
        ..opts(&d)
    };
    let first = row(&check(&o).unwrap(), "a");
    assert_eq!(first["pass"], json!(false), "{first}");
    assert_eq!(first["pixels"]["changed"], json!(32 * 32), "{first}");
    assert_eq!(row(&check(&o).unwrap(), "a")["cached"], json!(true));
    // The same render and baseline against another base render: computed again.
    write_png(&d.join("base/a.png"), 250);
    let other = row(&check(&o).unwrap(), "a");
    assert_eq!(other["cached"], json!(false), "{other}");
    assert_eq!(other["pixels"]["changed"], json!(0), "{other}");
    // No base render for the entry is a key of its own too.
    fs::remove_file(d.join("base/a.png")).unwrap();
    let none = row(&check(&o).unwrap(), "a");
    assert_eq!(none["cached"], json!(false), "{none}");
    assert!(none["pixels"].is_null(), "{none}");
    let _ = fs::remove_dir_all(&d);
}

/// A 900×600 white render with a 40×16 badge filled with `fill`.
fn badge_png(path: &Path, fill: [u8; 3]) {
    let px: Vec<u8> = (0..900 * 600)
        .flat_map(|i| {
            let (x, y) = (i % 900, i / 900);
            let c = if (400..440).contains(&x) && (300..316).contains(&y) {
                fill
            } else {
                [255; 3]
            };
            [c[0], c[1], c[2], 255]
        })
        .collect();
    io::encode_png(path, 900, 600, &px).unwrap();
}

#[test]
fn a_badge_changing_color_fails_on_the_color_rule_unless_the_project_turns_it_off() {
    let d = scratch("check-color");
    badge_png(&d.join("png/a.png"), [241, 242, 245]);
    super::capture_png(
        &d.join("png/a.png"),
        &d.join("s/a.psig"),
        64,
        true,
        None,
        None,
    )
    .unwrap();
    let write = |gate: Value| {
        let m = json!({ "gate": gate, "stories": [{ "id": "a", "sig": "s/a.psig" }] });
        fs::write(d.join("m.json"), m.to_string()).unwrap();
    };
    write(json!({ "threshold": 24, "minCells": 3 }));
    let same = row(&check(&opts(&d)).unwrap(), "a");
    assert_eq!(same["pass"], json!(true));
    assert_eq!(
        same["color"]["flatArea"],
        json!(0),
        "same file: measured, nothing moved"
    );
    assert_eq!(
        same["differs"],
        json!(false),
        "the same file differs in nothing"
    );
    // #327's wash: grey to the success tint, ΔE00 7.8, under every luminance rule; the flat area is
    // the badge inside its 1px edge (38 × 14).
    badge_png(&d.join("png/a.png"), [222, 233, 226]);
    let r = row(&check(&opts(&d)).unwrap(), "a");
    assert_eq!(r["pass"], json!(false), "{r}");
    assert_eq!(
        r["reasons"][0],
        json!("color ΔE00 7.8 over 532 px (flat area) >= 3")
    );
    assert!(
        r["reasons"][1]
            .as_str()
            .unwrap()
            .starts_with("color cells "),
        "{r}"
    );
    assert_eq!(r["color"]["flatArea"], json!(532));
    assert!(r["differs"].is_null(), "a failing row is not measured");
    assert_eq!(
        r["gate"]["color"],
        json!({ "deltaE": 3.0, "minArea": 64, "cellDeltaE": 5.0, "minCells": 3 })
    );
    // Off: the row passes and records the rule as off.
    write(json!({ "threshold": 24, "minCells": 3, "color": false }));
    let off = row(&check(&opts(&d)).unwrap(), "a");
    assert_eq!(off["pass"], json!(true));
    assert!(off["gate"]["color"].is_null() && off["color"].is_null());
    assert_eq!(
        off["differs"],
        json!(true),
        "passes, while its pixels are not the baseline's"
    );
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn differs_says_whether_a_passing_render_is_the_baseline_image_pixel_for_pixel() {
    let d = scratch("check-differs");
    badge_png(&d.join("png/a.png"), [241, 242, 245]);
    super::capture_png(
        &d.join("png/a.png"),
        &d.join("s/a.psig"),
        64,
        true,
        None,
        None,
    )
    .unwrap();
    let m = json!({ "gate": { "threshold": 24, "minCells": 3 }, "stories": [{ "id": "a", "sig": "s/a.psig" }] });
    fs::write(d.join("m.json"), m.to_string()).unwrap();
    let cache = d.join("cache");
    let o = CheckOpts {
        cache: Some(cache.clone()),
        ..opts(&d)
    };
    assert_eq!(row(&check(&o).unwrap(), "a")["differs"], json!(false));
    // One step on one channel of the badge: every rule passes it, and the pixels are not the same.
    badge_png(&d.join("png/a.png"), [241, 242, 244]);
    let r = row(&check(&o).unwrap(), "a");
    assert_eq!(r["pass"], json!(true), "{r}");
    assert_eq!(r["differs"], json!(true));
    let again = row(&check(&o).unwrap(), "a");
    assert_eq!(again["cached"], json!(true));
    assert_eq!(again["differs"], json!(true), "a cached row keeps it");
    let _ = fs::remove_dir_all(&d);
}

#[test]
fn a_row_records_the_sha256_of_the_baseline_bytes_it_compared() {
    let d = scratch("check-base-sha");
    store(&d, &["a"], &[]);
    let sha = |p: &Path| pxsig_core::hash::sha256_hex(&fs::read(p).unwrap());
    let sig = d.join("s/a.psig");
    let o = CheckOpts {
        cache: Some(d.join("cache")),
        ..opts(&d)
    };
    let fresh = check(&o).unwrap();
    assert_eq!(row(&fresh, "a")["baselineSha256"], json!(sha(&sig)));
    let cached = check(&o).unwrap();
    assert_eq!(row(&cached, "a")["cached"], json!(true));
    assert_eq!(
        row(&cached, "a")["baselineSha256"],
        json!(sha(&sig)),
        "a cache hit too"
    );
    // Another baseline (written since): the next check names its bytes, not the old ones.
    write_png(&d.join("png/a2.png"), 200);
    super::capture_png(&d.join("png/a2.png"), &sig, 16, true, None, None).unwrap();
    let again = check(&o).unwrap();
    assert_eq!(row(&again, "a")["baselineSha256"], json!(sha(&sig)));
    assert_ne!(
        row(&again, "a")["baselineSha256"],
        row(&fresh, "a")["baselineSha256"]
    );
    let _ = fs::remove_dir_all(&d);
}
