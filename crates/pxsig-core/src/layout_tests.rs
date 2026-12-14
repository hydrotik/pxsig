//! Layout fingerprints on synthetic text records: what changes one (reflow, wrap, show and hide,
//! reorder, overflow) and what does not (colour, fluid growth, long text re-wrapping), and where
//! the comparison says it cannot tell.

use super::*;
use serde_json::{json, Value};

/// A run: path, string, boxes.
type R<'a> = (&'a str, &'a str, &'a [TextBox]);
/// An element: path, tag, box.
type E<'a> = (&'a str, &'a str, TextBox);

fn record(frame_w: f64, runs: &[R], els: &[E], extra: Value) -> Record {
    let runs: Vec<Value> = runs
        .iter()
        .map(|(p, s, b)| json!({ "path": p, "s": s, "st": 0, "boxes": b }))
        .collect();
    let els: Vec<Value> = els
        .iter()
        .map(|(p, t, b)| json!({ "path": p, "tag": t, "box": b }))
        .collect();
    let mut v = json!({ "v": 1, "frame": { "w": frame_w, "h": 600 }, "styles": [],
        "runs": runs, "elements": els, "truncated": false,
        "skipped": { "iframes": 0, "closedShadow": 0, "hidden": 0, "fields": 0, "ignored": 0,
            "clipped": 0, "covered": 0, "offFrame": 0 } });
    if let (Some(o), Some(e)) = (v.as_object_mut(), extra.as_object()) {
        for (k, x) in e {
            o.insert(k.clone(), x.clone());
        }
    }
    Record::parse(v.to_string().as_bytes()).unwrap()
}

fn layout(w: f64, runs: &[R], els: &[E]) -> Layout {
    Layout::new(&record(w, runs, els, json!({})), Some(w))
}

/// A toolbar of two buttons, `Save` and `Cancel`, at `width`: beside when `wide`, else stacked.
fn toolbar(width: f64, wide: bool) -> Layout {
    let (b2x, b2y) = if wide { (90.0, 0.0) } else { (0.0, 40.0) };
    let w = width.min(80.0);
    layout(
        width,
        &[
            ("0/0/0/#0", "Save", &[[10.0, 8.0, 30.0, 16.0]]),
            ("0/0/1/#0", "Cancel", &[[b2x + 10.0, b2y + 8.0, 40.0, 16.0]]),
        ],
        &[
            ("0/0/0", "button", [0.0, 0.0, w, 32.0]),
            ("0/0/1", "button", [b2x, b2y, w, 32.0]),
        ],
    )
}

#[test]
fn the_same_record_is_the_same_layout() {
    let (a, b) = (toolbar(800.0, true), toolbar(800.0, true));
    assert_eq!(a.fingerprint(), b.fingerprint());
    let d = compare(&a, &b);
    assert_eq!(d.verdict, Verdict::Same);
    assert!(d.what.is_empty() && d.unclear.is_empty() && d.unsure.is_none());
    let fp = a.fingerprint();
    assert_eq!(fp.hash.len(), 16);
    assert!(fp.hash.chars().all(|c| c.is_ascii_hexdigit()));
    assert_eq!((fp.items, fp.groups, fp.wrapped), (4, 1, 0));
}

#[test]
fn beside_to_below_is_a_layout_change() {
    let (a, b) = (toolbar(400.0, false), toolbar(408.0, true));
    assert_ne!(a.fingerprint().hash, b.fingerprint().hash);
    let d = compare(&a, &b);
    assert_eq!(d.verdict, Verdict::Different);
    assert_eq!(d.what, vec!["the group of button \"Save\": below → beside"]);
}

#[test]
fn fluid_growth_is_not_a_layout_change() {
    // Same arrangement, every box wider and further right at the wider width.
    let a = layout(
        600.0,
        &[("0/0/#0", "Title", &[[10.0, 10.0, 50.0, 20.0]])],
        &[
            ("0/1", "div", [0.0, 40.0, 290.0, 100.0]),
            ("0/2", "div", [300.0, 40.0, 290.0, 120.0]),
        ],
    );
    let b = layout(
        700.0,
        &[("0/0/#0", "Title", &[[12.0, 10.0, 50.0, 20.0]])],
        &[
            ("0/1", "div", [0.0, 40.0, 340.0, 90.0]),
            ("0/2", "div", [350.0, 40.0, 340.0, 100.0]),
        ],
    );
    assert_eq!(a.fingerprint().hash, b.fingerprint().hash);
    assert_eq!(compare(&a, &b).verdict, Verdict::Same);
}

#[test]
fn colour_only_changes_leave_the_fingerprint_alone() {
    let base = |st: usize| {
        let v = json!({ "v": 1, "frame": { "w": 400, "h": 100 },
            "styles": [{ "color": "rgb(0, 0, 0)" }, { "color": "rgb(200, 0, 0)" }],
            "runs": [{ "path": "0/#0", "s": "Hello", "st": st, "boxes": [[0, 0, 40, 16]] }],
            "elements": [{ "path": "1", "tag": "div", "box": [0, 20, 400, 40] }],
            "truncated": false });
        Layout::parse(v.to_string().as_bytes(), Some(400.0)).unwrap()
    };
    let (a, b) = (base(0), base(1));
    assert_eq!(a.fingerprint(), b.fingerprint());
    assert_eq!(compare(&a, &b).verdict, Verdict::Same);
}

#[test]
fn a_short_label_wrapping_is_a_layout_change() {
    let one: &[TextBox] = &[[0.0, 0.0, 90.0, 16.0]];
    let two: &[TextBox] = &[[0.0, 0.0, 40.0, 16.0], [0.0, 18.0, 46.0, 16.0]];
    let a = layout(300.0, &[("0/#0", "Save changes", two)], &[]);
    let b = layout(308.0, &[("0/#0", "Save changes", one)], &[]);
    assert_eq!(a.fingerprint().wrapped, 1);
    assert_ne!(a.fingerprint().hash, b.fingerprint().hash);
    let d = compare(&a, &b);
    assert_eq!(d.verdict, Verdict::Different);
    assert_eq!(d.what, vec!["wrap: \"Save changes\" 2+ lines → 1 line"]);
}

#[test]
fn a_long_run_rewrapping_is_not() {
    let s = "A paragraph long enough to re-wrap at every width of the sweep";
    let three: &[TextBox] = &[
        [0.0, 0.0, 200.0, 16.0],
        [0.0, 18.0, 200.0, 16.0],
        [0.0, 36.0, 40.0, 16.0],
    ];
    let two: &[TextBox] = &[[0.0, 0.0, 300.0, 16.0], [0.0, 18.0, 140.0, 16.0]];
    let a = layout(200.0, &[("0/#0", s, three)], &[]);
    let b = layout(300.0, &[("0/#0", s, two)], &[]);
    assert_eq!(a.fingerprint().hash, b.fingerprint().hash);
    assert_eq!(compare(&a, &b).verdict, Verdict::Same);
}

#[test]
fn boxes_on_one_line_count_as_one() {
    assert_eq!(lines(&[[0.0, 0.0, 20.0, 16.0], [30.0, 1.0, 20.0, 15.0]]), 1);
    assert_eq!(lines(&[[0.0, 0.0, 20.0, 16.0], [0.0, 18.0, 20.0, 16.0]]), 2);
    assert_eq!(lines(&[]), 0);
}

/// A nav of five links at the wider width; at the narrower one a menu button (an svg) instead.
fn nav(wide: bool) -> Layout {
    let names = ["Home", "About", "Blog", "Shop", "Help"];
    let paths: Vec<String> = (0..5).map(|n| format!("0/0/{n}/#0")).collect();
    let boxes: Vec<[TextBox; 1]> = (0..5)
        .map(|n| [[n as f64 * 60.0, 10.0, 40.0, 16.0]])
        .collect();
    let runs: Vec<R> = (0..5)
        .map(|n| (paths[n].as_str(), names[n], &boxes[n][..]))
        .collect();
    if wide {
        layout(800.0, &runs, &[])
    } else {
        layout(700.0, &[], &[("0/1/0", "svg", [0.0, 8.0, 20.0, 20.0])])
    }
}

#[test]
fn a_nav_collapsing_into_a_menu_is_shown_and_hidden() {
    let d = compare(&nav(false), &nav(true));
    assert_eq!(d.verdict, Verdict::Different);
    assert_eq!(
        d.what,
        vec![
            "hidden: svg",
            "shown: \"Home\", \"About\", \"Blog\" and 2 more"
        ]
    );
}

#[test]
fn a_reorder_is_a_layout_change() {
    let row = |w: f64, reversed: bool| {
        let (x0, x1) = if reversed { (200.0, 0.0) } else { (0.0, 200.0) };
        layout(
            w,
            &[],
            &[
                ("0/0", "img", [x0, 0.0, 100.0, 100.0]),
                ("0/1", "img", [x1, 0.0, 100.0, 100.0]),
            ],
        )
    };
    let d = compare(&row(600.0, true), &row(608.0, false));
    assert_eq!(d.verdict, Verdict::Different);
    assert_eq!(d.what, vec!["the group of img: beside reversed → beside"]);
}

#[test]
fn children_in_wrappers_are_arranged_at_their_common_parent() {
    // Each button sits in an unpainted wrapper; the toolbar itself is not recorded either.
    let at = |w: f64, wide: bool| {
        let (x, y) = if wide { (100.0, 0.0) } else { (0.0, 40.0) };
        layout(
            w,
            &[],
            &[
                ("0/0/0/0", "button", [0.0, 0.0, 80.0, 32.0]),
                ("0/0/1/0", "button", [x, y, 80.0, 32.0]),
            ],
        )
    };
    let d = compare(&at(400.0, false), &at(408.0, true));
    assert_eq!(d.verdict, Verdict::Different);
    assert_eq!(d.what, vec!["the group of button: below → beside"]);
}

#[test]
fn a_recorded_parent_names_its_group() {
    let at = |w: f64, wide: bool| {
        let (x, y) = if wide { (100.0, 0.0) } else { (0.0, 40.0) };
        layout(
            w,
            &[("0/0/#0", "Filters", &[[4.0, 4.0, 40.0, 16.0]])],
            &[
                ("0", "section", [0.0, 0.0, w, 200.0]),
                ("0/1", "button", [0.0, 30.0, 80.0, 32.0]),
                ("0/2", "button", [x, 30.0 + y, 80.0, 32.0]),
            ],
        )
    };
    let d = compare(&at(400.0, false), &at(408.0, true));
    assert_eq!(
        d.what,
        vec!["section \"Filters\": below ×2 → below, beside"]
    );
}

#[test]
fn inline_content_is_left_out_of_the_arrangement() {
    // `Hello <b>world</b> again`: the parent has text nodes of its own, so its children flow.
    let at = |w: f64, wrapped: bool| {
        let (x, y) = if wrapped { (0.0, 18.0) } else { (50.0, 0.0) };
        layout(
            w,
            &[
                ("0/#0", "Hello", &[[0.0, 0.0, 40.0, 16.0]]),
                ("0/0/#0", "world", &[[x, y, 40.0, 16.0]]),
                ("0/#1", "again", &[[x + 50.0, y, 40.0, 16.0]]),
            ],
            &[],
        )
    };
    let (a, b) = (at(90.0, true), at(200.0, false));
    assert_eq!(a.fingerprint().groups, 0);
    assert_eq!(compare(&a, &b).verdict, Verdict::Same);
}

#[test]
fn a_text_only_child_with_long_text_flows() {
    let s = "A sentence that is longer than forty characters in all";
    let at = |w: f64, below: bool| {
        let y = if below { 40.0 } else { 0.0 };
        let x = if below { 0.0 } else { 300.0 };
        layout(
            w,
            &[
                ("0/0/#0", s, &[[0.0, 0.0, 280.0, 16.0]]),
                ("0/1/#0", "More", &[[x, y, 40.0, 16.0]]),
            ],
            &[],
        )
    };
    assert_eq!(
        compare(&at(300.0, true), &at(400.0, false)).verdict,
        Verdict::Same
    );
}

#[test]
fn overflow_and_text_off_the_frame_are_layout_changes() {
    let wide = Layout::new(
        &record(
            420.0,
            &[("0/#0", "x", &[[0.0, 0.0, 10.0, 16.0]])],
            &[],
            json!({}),
        ),
        Some(400.0),
    );
    let fits = layout(408.0, &[("0/#0", "x", &[[0.0, 0.0, 10.0, 16.0]])], &[]);
    let d = compare(&wide, &fits);
    assert_eq!(d.verdict, Verdict::Different);
    assert_eq!(d.what, vec!["overflow: wider than the frame → fits"]);
    assert!(wide.fingerprint().overflow);

    let off = Layout::new(
        &record(
            400.0,
            &[("0/#0", "x", &[[0.0, 0.0, 10.0, 16.0]])],
            &[],
            json!({ "skipped": { "offFrame": 2 } }),
        ),
        Some(400.0),
    );
    let d = compare(
        &off,
        &layout(408.0, &[("0/#0", "x", &[[0.0, 0.0, 10.0, 16.0]])], &[]),
    );
    assert_eq!(d.what, vec!["off frame: text outside the frame → fits"]);
}

#[test]
fn without_a_width_overflow_is_not_read() {
    let r = record(
        2000.0,
        &[("0/#0", "x", &[[0.0, 0.0, 10.0, 16.0]])],
        &[],
        json!({}),
    );
    assert!(!Layout::new(&r, None).fingerprint().overflow);
}

#[test]
fn a_box_that_only_paint_can_explain_is_unsure() {
    // A textless div appears: hidden before, or only its background became visible.
    let run: R = ("0/0/#0", "Card", &[[8.0, 8.0, 40.0, 16.0]]);
    let a = layout(500.0, &[run], &[]);
    let b = layout(508.0, &[run], &[("0/1", "div", [0.0, 40.0, 500.0, 1.0])]);
    let d = compare(&a, &b);
    assert_eq!(d.verdict, Verdict::Unsure);
    assert_eq!(d.unclear, vec!["shown (or only its paint changed): div"]);
    assert!(d.unsure.unwrap().contains("something other than layout"));
}

#[test]
fn a_painted_box_with_its_text_appearing_is_sure() {
    let a = layout(500.0, &[], &[("0/9", "img", [0.0, 0.0, 10.0, 10.0])]);
    let b = layout(
        508.0,
        &[("0/1/#0", "Banner", &[[8.0, 48.0, 40.0, 16.0]])],
        &[
            ("0/9", "img", [0.0, 0.0, 10.0, 10.0]),
            ("0/1", "div", [0.0, 40.0, 500.0, 30.0]),
        ],
    );
    let d = compare(&a, &b);
    assert_eq!(d.verdict, Verdict::Different);
    assert_eq!(d.what, vec!["shown: div \"Banner\""]);
}

#[test]
fn a_relation_at_the_edge_of_its_threshold_is_unsure() {
    // The second box overlaps the first vertically by 55% at one width and 45% at the other.
    let at = |w: f64, top: f64| {
        layout(
            w,
            &[],
            &[
                ("0/0", "svg", [0.0, 0.0, 40.0, 20.0]),
                ("0/1", "svg", [50.0, top, 40.0, 20.0]),
            ],
        )
    };
    let d = compare(&at(500.0, 9.0), &at(508.0, 11.0));
    assert_eq!(d.verdict, Verdict::Unsure);
    assert_eq!(
        d.unclear,
        vec!["the group of svg: beside → below (at the edge of a threshold)"]
    );
    // Well clear of the threshold, the same move is a layout change.
    assert_eq!(
        compare(&at(500.0, 0.0), &at(508.0, 30.0)).verdict,
        Verdict::Different
    );
}

#[test]
fn a_record_cut_at_the_cap_is_unsure() {
    let run: R = ("0/#0", "x", &[[0.0, 0.0, 10.0, 16.0]]);
    let cut = Layout::new(
        &record(400.0, &[run], &[], json!({ "truncated": true })),
        Some(400.0),
    );
    let d = compare(&cut, &layout(408.0, &[run], &[]));
    assert_eq!(d.verdict, Verdict::Unsure);
    assert_eq!(
        d.unsure.as_deref(),
        Some("the record at 400 is cut at the cap: the rest is not recorded")
    );
    assert!(cut.fingerprint().truncated);
}

#[test]
fn an_empty_record_is_unsure() {
    let run: R = ("0/#0", "x", &[[0.0, 0.0, 10.0, 16.0]]);
    let empty = Layout::new(&record(400.0, &[], &[], json!({})), None);
    let d = compare(&layout(392.0, &[run], &[]), &empty);
    assert_eq!(d.verdict, Verdict::Unsure);
    assert_eq!(
        d.unsure.as_deref(),
        Some("nothing is recorded at the wider width")
    );
}

#[test]
fn unrecorded_iframes_make_an_equal_layout_unsure() {
    let run: R = ("0/#0", "x", &[[0.0, 0.0, 10.0, 16.0]]);
    let framed = |w: f64| {
        Layout::new(
            &record(w, &[run], &[], json!({ "skipped": { "iframes": 1 } })),
            Some(w),
        )
    };
    let d = compare(&framed(400.0), &framed(408.0));
    assert_eq!(d.verdict, Verdict::Unsure);
    assert_eq!(
        d.unsure.as_deref(),
        Some("1 iframe not recorded at 400; 1 iframe not recorded at 408: their layout is not compared")
    );
    // What the records do show still counts.
    let d = compare(
        &framed(400.0),
        &layout(408.0, &[], &[("0/1", "svg", [0.0, 0.0, 9.0, 9.0])]),
    );
    assert_eq!(d.verdict, Verdict::Different);
}

#[test]
fn a_string_changing_at_a_width_is_a_layout_change() {
    let a = layout(400.0, &[("0/#0", "Set.", &[[0.0, 0.0, 30.0, 16.0]])], &[]);
    let b = layout(
        408.0,
        &[("0/#0", "Settings", &[[0.0, 0.0, 60.0, 16.0]])],
        &[],
    );
    let d = compare(&a, &b);
    assert_eq!(d.verdict, Verdict::Different);
    assert_eq!(d.what, vec!["text: \"Set.\" → \"Settings\""]);
}

#[test]
fn the_fingerprint_does_not_depend_on_record_order() {
    let r1: R = ("0/0/#0", "One", &[[0.0, 0.0, 30.0, 16.0]]);
    let r2: R = ("0/1/#0", "Two", &[[40.0, 0.0, 30.0, 16.0]]);
    let a = layout(400.0, &[r1, r2], &[]);
    let b = layout(400.0, &[r2, r1], &[]);
    assert_eq!(a.fingerprint(), b.fingerprint());
}

#[test]
fn the_evidence_names_no_width() {
    // The same change found at two different places in the range reads the same.
    let low = compare(&toolbar(400.0, false), &toolbar(408.0, true));
    let high = compare(&toolbar(900.0, false), &toolbar(901.0, true));
    assert_eq!(low.what, high.what);
}

#[test]
fn parse_reads_version_1_only_and_drops_runs_without_boxes() {
    assert!(Layout::parse(br#"{"v":2,"runs":[],"elements":[]}"#, None).is_err());
    assert!(Layout::parse(b"nope", None).is_err());
    let l = Layout::parse(
        br#"{"v":1,"runs":[{"path":"0/#0","s":"x","st":0,"boxes":[]}],"elements":[]}"#,
        None,
    )
    .unwrap();
    assert_eq!(l.fingerprint().items, 0);
}

#[test]
fn a_breakpoint_is_kept_only_when_the_layouts_surely_differ() {
    let (a, b) = (toolbar(400.0, false), toolbar(408.0, true));
    let bp = Breakpoint::between(400, &a, 408, &b).unwrap();
    assert_eq!((bp.lo, bp.hi), (400, 408));
    assert_eq!(bp.what, compare(&a, &b).what);
    assert_eq!(
        (bp.from.as_str(), bp.to.as_str()),
        (a.fingerprint().hash.as_str(), b.fingerprint().hash.as_str())
    );
    assert!(Breakpoint::between(400, &a, 408, &a.clone()).is_none());
    let run: R = ("0/#0", "Card", &[[8.0, 8.0, 40.0, 16.0]]);
    let unsure = (
        layout(500.0, &[run], &[]),
        layout(508.0, &[run], &[("0/1", "div", [0.0, 40.0, 500.0, 1.0])]),
    );
    assert!(Breakpoint::between(500, &unsure.0, 508, &unsure.1).is_none());
}

#[test]
fn the_diff_serialises_for_the_cli() {
    let d = compare(&toolbar(400.0, false), &toolbar(408.0, true));
    let v = serde_json::to_value(&d).unwrap();
    assert_eq!(v["verdict"], "different");
    assert!(v.get("unsure").is_none());
    let fp = serde_json::to_value(toolbar(400.0, false).fingerprint()).unwrap();
    assert_eq!(fp["offFrame"], false);
    assert!(fp.get("truncated").is_none());
}

#[test]
fn a_painted_box_holding_an_icon_that_goes_is_sure() {
    // The div alone could be paint; the svg inside it is recorded whatever its colour.
    let run: R = ("0/0/#0", "Card", &[[8.0, 8.0, 40.0, 16.0]]);
    let a = layout(
        500.0,
        &[run],
        &[
            ("0/1", "div", [0.0, 40.0, 40.0, 40.0]),
            ("0/1/0", "svg", [8.0, 48.0, 24.0, 24.0]),
        ],
    );
    let b = layout(508.0, &[run], &[]);
    let d = compare(&a, &b);
    assert_eq!(d.verdict, Verdict::Different);
    assert_eq!(d.what, vec!["hidden: div"]);
    assert!(d.unclear.is_empty());
}

#[test]
fn a_whole_tree_swapping_stays_cheap() {
    // 5,000 runs (the record's cap) replaced by 5,000 others: every one only on one side.
    let paths: Vec<(String, String)> = (0..5000)
        .map(|n| {
            (
                format!("0/{}/{}/#0", n / 100, n % 100),
                format!("0/{}/{}/#0", 60 + n / 100, n % 100),
            )
        })
        .collect();
    let bx: &[TextBox] = &[[0.0, 0.0, 10.0, 16.0]];
    let a: Vec<R> = paths.iter().map(|(p, _)| (p.as_str(), "a", bx)).collect();
    let b: Vec<R> = paths.iter().map(|(_, q)| (q.as_str(), "b", bx)).collect();
    let d = compare(&layout(400.0, &a, &[]), &layout(408.0, &b, &[]));
    assert_eq!(d.verdict, Verdict::Different);
    assert_eq!(d.what.len(), 2);
}
