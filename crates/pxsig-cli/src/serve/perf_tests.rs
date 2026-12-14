//! `perf` through `dispatch` and the stdio loop: the same answers as `pxsig_core::perf`, one per
//! item, and a bad item answers its own error.

use super::*;

fn timing(current: Value) -> Value {
    json!({
        "metric": "ms.mount",
        "check": "b-9",
        "anchor": { "centre": 12.4, "spread": 0.9 },
        "samples": (0..24).map(|i| json!({ "v": if i % 2 == 0 { 11.8 } else { 13.0 }, "check": format!("b-{}", i / 6) })).collect::<Vec<_>>(),
        "current": current,
    })
}

#[test]
fn perf_answers_each_timing_and_count_in_order() {
    let a = dispatch(
        "perf",
        &json!({
            "timings": [timing(json!([11.8, 13.0])), timing(json!([30.0])), timing(json!([]))],
            "counts": [{ "anchor": { "mount.commits": 2 }, "current": { "mount.commits": 3 } }],
        }),
    )
    .unwrap();
    let t = a["timings"].as_array().unwrap();
    assert_eq!(t.len(), 3);
    assert_eq!(t[0]["verdict"], "ok");
    assert_eq!(t[0]["state"], "learning");
    assert_eq!(t[0]["next"], json!({ "state": "hardened", "outOfBand": 0 }));
    assert_eq!(t[1]["verdict"], "possible");
    assert_eq!(t[1]["test"], "range");
    assert_eq!(t[1]["outside"], json!({ "above": 1, "below": 0, "of": 1 }));
    assert_eq!(
        t[2],
        json!({ "error": "ms.mount: no samples in this check" })
    );
    // The library's answer, field for field.
    let direct =
        pxsig_core::perf::evaluate(&serde_json::from_value(timing(json!([30.0]))).unwrap())
            .unwrap();
    assert_eq!(t[1], serde_json::to_value(direct).unwrap());
    assert_eq!(
        a["counts"],
        json!([[{ "metric": "mount.commits", "before": 2.0, "after": 3.0 }]])
    );
}

#[test]
fn perf_refuses_bad_params_and_bad_items() {
    assert_eq!(
        dispatch("perf", &json!({})).unwrap(),
        json!({ "timings": [], "counts": [] })
    );
    assert_eq!(
        dispatch("perf", &json!({ "timings": {} }))
            .unwrap_err()
            .to_string(),
        "`timings` must be an array"
    );
    // A string where a number goes, a negative sample, a reset that does not exist.
    let mut neg = timing(json!([1.0]));
    neg["samples"][0]["v"] = json!(-1.0);
    let mut reset = timing(json!([1.0]));
    reset["reset"] = json!("moon");
    let a = dispatch(
        "perf",
        &json!({ "timings": [timing(json!(["12"])), neg, reset], "counts": [{ "anchor": {} }] }),
    )
    .unwrap();
    for item in a["timings"]
        .as_array()
        .unwrap()
        .iter()
        .chain(a["counts"].as_array().unwrap())
    {
        assert!(item["error"].is_string(), "{item}");
    }
    assert_eq!(a["timings"][1]["error"], "samples[0] is negative (-1)");
}

#[test]
fn a_number_json_cannot_hold_fails_the_request_line_not_the_loop() {
    // 1e999 is infinite: serde_json refuses the line, and the loop answers the next one.
    let mut out = Vec::new();
    let lines = [
        r#"{"id":1,"method":"perf","params":{"timings":[{"metric":"x","current":[1e999]}]}}"#,
        r#"{"id":2,"method":"perf","params":{"timings":[{"metric":"x","current":[1]}]}}"#,
    ];
    serve_lines(lines.join("\n").as_bytes(), &mut out).unwrap();
    let a: Vec<Value> = String::from_utf8(out)
        .unwrap()
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    assert!(
        a[0]["error"].as_str().unwrap().starts_with("bad request: "),
        "{}",
        a[0]
    );
    assert_eq!(a[1]["result"]["timings"][0]["verdict"], "ok");
    assert_eq!(
        a[1]["result"]["timings"][0]["say"],
        "ok: x 1.0 ms, no range yet"
    );
}
