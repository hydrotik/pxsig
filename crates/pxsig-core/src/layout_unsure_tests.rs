//! Where the records cannot tell a layout change from something else, `compare` says unsure,
//! never same: content that may flow like a paragraph, paths shifted by an element that draws
//! nothing, a painted box that may only have changed paint, items lost at the frame's edge.

use super::tests::{layout, record, E, R};
use super::*;
use serde_json::json;

const LONG1: &str = "A paragraph long enough to re-wrap at every width of the sweep";
const LONG2: &str = "Another paragraph that also runs well past forty characters";

fn unsure_naming(d: &LayoutDiff, part: &str) {
    assert_eq!(d.verdict, Verdict::Unsure, "{d:?}");
    assert!(d.unclear.iter().any(|u| u.contains(part)), "{d:?}");
}

#[test]
fn inline_content_re_flowing_is_unsure_and_keeps_the_hash() {
    // `Hello <b>world</b> again`: the parent has text nodes of its own, so its children may flow.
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
    assert_eq!(a.fingerprint().hash, b.fingerprint().hash);
    unsure_naming(&compare(&a, &b), "(inline or long text: may be re-flow)");
}

#[test]
fn a_short_sibling_of_long_text_moving_is_unsure() {
    let at = |w: f64, below: bool| {
        let (x, y) = if below { (0.0, 40.0) } else { (300.0, 0.0) };
        layout(
            w,
            &[
                ("0/0/#0", LONG1, &[[0.0, 0.0, 280.0, 16.0]]),
                ("0/1/#0", "More", &[[x, y, 40.0, 16.0]]),
            ],
            &[],
        )
    };
    unsure_naming(
        &compare(&at(300.0, true), &at(400.0, false)),
        "below → beside",
    );
}

#[test]
fn a_sidebar_moving_above_unpainted_paragraphs_is_not_same() {
    let at = |w: f64, wide: bool| {
        let (mx, my) = if wide { (200.0, 0.0) } else { (0.0, 80.0) };
        layout(
            w,
            &[
                ("0/0/0/#0", "Home", &[[0.0, 0.0, 40.0, 16.0]]),
                ("0/0/1/#0", "About", &[[0.0, 20.0, 40.0, 16.0]]),
                (
                    "0/1/0/#0",
                    LONG1,
                    &[[mx, my, 300.0, 16.0], [mx, my + 18.0, 200.0, 16.0]],
                ),
                (
                    "0/1/1/#0",
                    LONG2,
                    &[[mx, my + 40.0, 300.0, 16.0], [mx, my + 58.0, 90.0, 16.0]],
                ),
            ],
            &[],
        )
    };
    unsure_naming(
        &compare(&at(600.0, false), &at(608.0, true)),
        "below → beside",
    );
}

#[test]
fn unpainted_cards_going_from_one_column_to_three_differ() {
    // Each card is a short heading over a long paragraph; neither card nor grid is painted.
    let at = |w: f64, wide: bool| {
        let mut runs: Vec<(String, &str, [TextBox; 1])> = Vec::new();
        for n in 0..3 {
            let (x, y) = if wide {
                (n as f64 * 220.0, 0.0)
            } else {
                (0.0, n as f64 * 120.0)
            };
            runs.push((
                format!("0/{n}/0/#0"),
                ["Card 1", "Card 2", "Card 3"][n],
                [[x, y, 60.0, 20.0]],
            ));
            runs.push((format!("0/{n}/1/#0"), LONG1, [[x, y + 30.0, 200.0, 60.0]]));
        }
        let rs: Vec<R> = runs
            .iter()
            .map(|(p, s, b)| (p.as_str(), *s, &b[..]))
            .collect();
        layout(w, &rs, &[])
    };
    let d = compare(&at(660.0, false), &at(668.0, true));
    assert_eq!(d.verdict, Verdict::Different);
    assert_eq!(
        d.what,
        vec!["the group of \"Card 1\": below ×2 → beside ×2"]
    );
}

#[test]
fn a_flex_header_with_its_own_text_turning_into_a_column_is_unsure() {
    // `<header>Title<nav>…</nav></header>`: a stray text node beside a nav.
    let at = |w: f64, row: bool| {
        let (x, y) = if row { (200.0, 0.0) } else { (0.0, 30.0) };
        layout(
            w,
            &[
                ("0/#0", "Title", &[[0.0, 0.0, 60.0, 20.0]]),
                ("0/0/0/#0", "Docs", &[[x, y, 40.0, 20.0]]),
                ("0/0/1/#0", "Blog", &[[x + 50.0, y, 40.0, 20.0]]),
            ],
            &[],
        )
    };
    unsure_naming(
        &compare(&at(400.0, false), &at(408.0, true)),
        "above → beside reversed",
    );
}

#[test]
fn an_icon_moving_above_its_label_is_unsure() {
    // `<button><svg/>Save</button>`.
    let at = |w: f64, beside: bool| {
        let (x, y) = if beside { (30.0, 4.0) } else { (4.0, 30.0) };
        layout(
            w,
            &[("0/0/#0", "Save", &[[x, y, 40.0, 16.0]])],
            &[
                ("0/0", "button", [0.0, 0.0, 80.0, 60.0]),
                ("0/0/0", "svg", [4.0, 4.0, 20.0, 20.0]),
            ],
        )
    };
    unsure_naming(
        &compare(&at(400.0, false), &at(408.0, true)),
        "button \"Save\"",
    );
}

#[test]
fn paths_shifted_by_an_element_that_draws_nothing_are_unsure() {
    // The same toolbar at `0/0` and, after an empty spacer, at `0/1`.
    let at = |w: f64, n: usize| {
        let p = [
            format!("0/{n}/0"),
            format!("0/{n}/1"),
            format!("0/{n}/0/#0"),
            format!("0/{n}/1/#0"),
        ];
        layout(
            w,
            &[
                (&p[2], "Save", &[[10.0, 8.0, 30.0, 16.0]]),
                (&p[3], "Cancel", &[[100.0, 8.0, 40.0, 16.0]]),
            ],
            &[
                (&p[0], "button", [0.0, 0.0, 80.0, 32.0]),
                (&p[1], "button", [90.0, 0.0, 80.0, 32.0]),
            ],
        )
    };
    unsure_naming(
        &compare(&at(400.0, 0), &at(408.0, 1)),
        "hidden and shown again at other paths",
    );
}

#[test]
fn a_box_that_only_gained_paint_changes_the_hash_but_not_the_verdict() {
    let run: R = ("0/0/#0", "Card", &[[8.0, 8.0, 40.0, 16.0]]);
    let a = layout(500.0, &[run], &[]);
    let b = layout(508.0, &[run], &[("0/0", "div", [0.0, 0.0, 100.0, 40.0])]);
    assert_ne!(a.fingerprint().hash, b.fingerprint().hash);
    unsure_naming(&compare(&a, &b), "(or only its paint changed)");
}

#[test]
fn an_item_lost_at_the_frame_edge_where_the_record_dropped_some_is_unsure() {
    // The last row of a bounded list leaves the frame as rows grow taller (frame 600 px high): the
    // narrower record counted a run clipped away.
    let row1: R = ("0/0/#0", "Row 1", &[[0.0, 500.0, 40.0, 16.0]]);
    let row2: R = ("0/1/#0", "Row 2", &[[0.0, 590.0, 40.0, 10.0]]);
    let narrow = Layout::new(
        &record(400.0, &[row1], &[], json!({ "skipped": { "clipped": 1 } })),
        Some(400.0),
    );
    let wide = layout(408.0, &[row1, row2], &[]);
    unsure_naming(&compare(&narrow, &wide), "at the frame's edge");
    // Nothing dropped at the narrower width: the row at the edge appearing is a layout change.
    let d = compare(&layout(400.0, &[row1], &[]), &wide);
    assert_eq!(d.verdict, Verdict::Different);
    assert_eq!(d.what, vec!["shown: \"Row 2\""]);
}

#[test]
fn a_frame_that_fits_its_content_is_not_an_edge() {
    // Element mode: the frame ends where the content ends, so the bottom row and a full-width bar
    // touch its edges. A nav collapsing into a menu icon there is still a sure change.
    let fit = |w: f64, runs: &[R], els: &[E]| {
        Layout::new(
            &record(w, runs, els, json!({ "frame": { "w": w, "h": 40 } })),
            Some(w),
        )
    };
    let narrow = fit(
        400.0,
        &[],
        &[
            ("0/0", "div", [0.0, 0.0, 400.0, 40.0]),
            ("0/0/1/0", "svg", [370.0, 10.0, 20.0, 30.0]),
        ],
    );
    let wide = fit(
        408.0,
        &[
            ("0/0/0/0/#0", "Home", &[[300.0, 24.0, 40.0, 16.0]]),
            ("0/0/0/1/#0", "About", &[[350.0, 24.0, 58.0, 16.0]]),
        ],
        &[("0/0", "div", [0.0, 0.0, 408.0, 40.0])],
    );
    let d = compare(&narrow, &wide);
    assert_eq!(d.verdict, Verdict::Different, "{d:?}");
    assert_eq!(d.what, vec!["hidden: svg", "shown: \"Home\", \"About\""]);
}

#[test]
fn run_strings_are_escaped_in_the_canonical_form() {
    // A string holding a line break and a tab cannot read as another item's line.
    let r = |s: &'static str| {
        record(
            400.0,
            &[("0/#0", s, &[[0.0, 0.0, 10.0, 16.0]])],
            &[],
            json!({}),
        )
    };
    let a = Layout::new(&r("x\ni\t0/#1\ty"), Some(400.0));
    let b = Layout::new(&r("x\\ni\\t0/#1\\ty"), Some(400.0));
    assert_ne!(a.fingerprint().hash, b.fingerprint().hash);
}
