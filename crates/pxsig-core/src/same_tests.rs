//! One member's change, described: synthetic RGBA images and text records for a recolour, a move,
//! an element on one side only, anti-aliasing kept out of the colour pairs, masks and the ink test.

use super::*;
use crate::shape;
use crate::text::TextBox;
use serde_json::{json, Value};

const W: usize = 120;
const H: usize = 80;
const BLUE: [u8; 3] = [0x3B, 0x82, 0xF6];
const DARK_BLUE: [u8; 3] = [0x25, 0x63, 0xEB];

/// A `w × h` white page.
fn page(w: usize, h: usize) -> Vec<u8> {
    vec![255u8; w * h * 4]
}

/// Fill `[x, y, w, h]` of a `W`-wide page with a colour.
fn fill(d: &mut [u8], [x, y, w, h]: [usize; 4], c: [u8; 3]) {
    let pw = d.len() / 4 / H;
    for yy in y..y + h {
        for xx in x..x + w {
            let i = (yy * pw + xx) * 4;
            d[i..i + 3].copy_from_slice(&c);
        }
    }
}

/// A text record: elements `(tag, path, box)` and runs `(path, key, string, boxes)`.
fn rec(els: &[(&str, &str, TextBox)], runs: &[(&str, Option<&str>, &str, &[TextBox])]) -> Record {
    let els: Vec<Value> = els
        .iter()
        .map(|(t, p, b)| json!({ "path": p, "tag": t, "box": b }))
        .collect();
    let runs: Vec<Value> = runs
        .iter()
        .map(|(p, k, s, b)| {
            let mut v = json!({ "path": p, "s": s, "st": 0, "boxes": b });
            if let Some(k) = k {
                v["key"] = json!(k);
            }
            v
        })
        .collect();
    let v = json!({ "v": 1, "frame": { "w": W, "h": H }, "styles": [], "runs": runs,
        "elements": els, "truncated": false });
    Record::parse(v.to_string().as_bytes()).unwrap()
}

fn describe_pair(
    a: &[u8],
    b: &[u8],
    ra: Option<&Record>,
    rb: Option<&Record>,
    masks: &[MaskRect],
) -> Description {
    let m = Member {
        base: (a, W, a.len() / 4 / W),
        cur: (b, W, b.len() / 4 / W),
        base_record: ra,
        cur_record: rb,
        masks,
    };
    describe(&m, &Params::default())
}

/// A button at (20, 20), 40×20, with the label "Save" inside it.
fn button() -> Record {
    rec(
        &[("button", "0/1", [20.0, 20.0, 40.0, 20.0])],
        &[("0/1/#0", None, "Save", &[[30.0, 25.0, 20.0, 10.0]])],
    )
}

#[test]
fn a_recolour_is_one_swap_on_its_element() {
    let (mut a, mut b) = (page(W, H), page(W, H));
    fill(&mut a, [20, 20, 40, 20], BLUE);
    fill(&mut b, [20, 20, 40, 20], DARK_BLUE);
    let r = button();
    let d = describe_pair(&a, &b, Some(&r), Some(&r), &[]);
    assert_eq!(d.changed_px, 800);
    // The block's edge pixels border white, so they are not flat: 38 × 18 flat pixels.
    assert_eq!(d.flat_px, 38 * 18);
    assert_eq!(
        d.colours,
        vec![Swap {
            from: "#3B82F6".into(),
            to: "#2563EB".into(),
            px: 684,
            share: 1.0
        }]
    );
    assert_eq!((d.colour_coverage, d.other_share), (1.0, 0.0));
    assert_eq!(d.unattributed_px, 0);
    // The label's box is innermost: its 200 pixels are the run's, the rest the button's.
    let labels: Vec<_> = d
        .elements
        .iter()
        .map(|e| (e.label.as_str(), e.px))
        .collect();
    assert_eq!(labels, [("button \"Save\"", 600), ("\"Save\"", 200)]);
    assert!(d.elements.iter().all(|e| e.geometry == Geometry::Same));
    assert!(d.elements.iter().all(|e| e.colour == Some(0)));
    assert_eq!(d.ink.kind, shape::Kind::Colour);
    assert_eq!(d.size_changed, None);
}

#[test]
fn a_move_is_attributed_to_both_places_of_the_element() {
    let (mut a, mut b) = (page(W, H), page(W, H));
    fill(&mut a, [10, 10, 20, 20], BLUE);
    fill(&mut b, [40, 10, 20, 20], BLUE);
    let ra = rec(&[("div", "0/0", [10.0, 10.0, 20.0, 20.0])], &[]);
    let rb = rec(&[("div", "0/0", [40.0, 10.0, 20.0, 20.0])], &[]);
    let d = describe_pair(&a, &b, Some(&ra), Some(&rb), &[]);
    assert_eq!(d.changed_px, 800);
    assert_eq!(d.unattributed_px, 0);
    assert_eq!(d.elements.len(), 1);
    let e = &d.elements[0];
    assert_eq!(
        (e.id.as_str(), e.label.as_str(), e.px),
        ("div 0/0", "div", 800)
    );
    assert_eq!(e.geometry, Geometry::Moved { dx: 30.0, dy: 0.0 });
    assert_eq!(d.ink.kind, shape::Kind::Shape);
    // White→blue and blue→white are two swaps, an equal share each.
    let pairs: Vec<_> = d
        .colours
        .iter()
        .map(|s| (s.from.as_str(), s.to.as_str()))
        .collect();
    assert_eq!(pairs, [("#3B82F6", "#FFFFFF"), ("#FFFFFF", "#3B82F6")]);
}

#[test]
fn a_move_within_move_px_is_the_same_place() {
    let a = page(W, H);
    let ra = rec(&[("div", "0/0", [10.0, 10.0, 20.0, 20.0])], &[]);
    let rb = rec(&[("div", "0/0", [10.4, 10.0, 20.0, 20.0])], &[]);
    let d = describe_pair(&a, &a, Some(&ra), Some(&rb), &[]);
    assert!(d.elements.is_empty());
}

#[test]
fn an_element_on_one_side_only_is_added_or_removed() {
    let (mut a, mut b) = (page(W, H), page(W, H));
    fill(&mut a, [70, 40, 30, 10], BLUE);
    fill(&mut b, [10, 40, 30, 10], DARK_BLUE);
    let ra = rec(
        &[("aside", "0/2", [70.0, 40.0, 30.0, 10.0])],
        &[("0/9/#0", None, "Gone", &[[5.0, 60.0, 20.0, 8.0]])],
    );
    let rb = rec(
        &[("nav", "0/3", [10.0, 40.0, 30.0, 10.0])],
        &[("0/8/#0", Some("menu"), "Menu", &[[90.0, 60.0, 20.0, 8.0]])],
    );
    let d = describe_pair(&a, &b, Some(&ra), Some(&rb), &[]);
    let got: Vec<_> = d
        .elements
        .iter()
        .map(|e| (e.id.as_str(), e.label.as_str(), e.px, e.geometry))
        .collect();
    assert_eq!(
        got,
        [
            ("aside 0/2", "aside", 300, Geometry::Removed),
            ("nav 0/3", "nav", 300, Geometry::Added),
            ("0/9/#0", "\"Gone\"", 0, Geometry::Removed),
            ("menu", "menu", 0, Geometry::Added),
        ]
    );
    assert_eq!(d.unattributed_px, 0);
}

#[test]
fn a_run_whose_path_changed_is_matched_by_its_string() {
    let a = page(W, H);
    let ra = rec(
        &[],
        &[("0/1/#0", None, "Total", &[[10.0, 10.0, 30.0, 10.0]])],
    );
    let rb = rec(
        &[],
        &[("0/2/#0", None, "Total", &[[10.0, 10.0, 30.0, 10.0]])],
    );
    let d = describe_pair(&a, &a, Some(&ra), Some(&rb), &[]);
    assert!(d.elements.is_empty(), "{:?}", d.elements);
}

#[test]
fn anti_aliasing_forms_no_colour_pair() {
    let (mut a, mut b) = (page(W, H), page(W, H));
    // A flat 20×20 swap, and a 1px anti-aliased stroke (grey steps) that darkens.
    fill(&mut a, [10, 10, 20, 20], BLUE);
    fill(&mut b, [10, 10, 20, 20], DARK_BLUE);
    for (x, (p, q)) in [(60, (200, 150)), (61, (120, 60)), (62, (200, 150))] {
        fill(&mut a, [x, 10, 1, 40], [p; 3]);
        fill(&mut b, [x, 10, 1, 40], [q; 3]);
    }
    let d = describe_pair(&a, &b, None, None, &[]);
    assert_eq!(d.changed_px, 400 + 120);
    assert_eq!(d.flat_px, 18 * 18);
    assert_eq!(d.colours.len(), 1);
    assert_eq!(
        (d.colours[0].from.as_str(), d.colours[0].to.as_str()),
        ("#3B82F6", "#2563EB")
    );
}

#[test]
fn near_colours_cluster_and_small_clusters_go_to_other() {
    let (mut a, mut b) = (page(W, H), page(W, H));
    // Two blues a step apart (ΔE00 < 2) swap to the same dark blue: one cluster.
    fill(&mut a, [0, 0, 60, 30], BLUE);
    fill(&mut a, [60, 0, 60, 30], [0x3B, 0x83, 0xF6]);
    fill(&mut b, [0, 0, 120, 30], DARK_BLUE);
    // A red→green swap of 10×10.
    fill(&mut a, [10, 50, 10, 10], [220, 30, 30]);
    fill(&mut b, [10, 50, 10, 10], [30, 160, 60]);
    let d = describe_pair(&a, &b, None, None, &[]);
    // Both blues are in it: 29 flat rows of 120 (the 30th borders white), half of each.
    assert_eq!(
        d.colours,
        vec![Swap {
            from: "#3B82F6".into(),
            to: "#2563EB".into(),
            px: 29 * 120,
            share: 0.982
        }]
    );
    // The red→green swap's 8×8 flat pixels are 1.8%, under the listed share.
    assert_eq!(d.flat_px, 29 * 120 + 64);
    assert_eq!((d.other_share, d.colour_coverage), (0.018, 0.982));
    assert_eq!(d.unattributed_px, d.changed_px);
    assert_eq!(d.records, Records::default());
}

#[test]
fn masked_pixels_are_left_out() {
    let (mut a, mut b) = (page(W, H), page(W, H));
    fill(&mut a, [10, 10, 20, 20], BLUE);
    fill(&mut b, [10, 10, 20, 20], DARK_BLUE);
    let d = describe_pair(&a, &b, None, None, &[[0, 0, 20, 80]]);
    assert_eq!((d.changed_px, d.masked_px), (200, 200));
}

#[test]
fn a_size_change_compares_the_top_left_region() {
    let mut a = page(W, H);
    let b = page(W, H + 10);
    fill(&mut a, [10, 10, 20, 20], BLUE);
    let d = describe_pair(&a, &b, None, None, &[]);
    assert_eq!(d.size_changed, Some(SizeChange { dw: 0, dh: 10 }));
    assert_eq!((d.width, d.height, d.changed_px), (W, H, 400));
    assert_eq!(d.ink.kind, shape::Kind::Shape);
    assert_eq!(d.ink.reason, "size 120×80 → 120×90");
}

#[test]
fn labels_are_cut_to_24_characters() {
    let r = rec(
        &[("p", "0/0", [0.0, 0.0, 10.0, 10.0])],
        &[(
            "0/0/#0",
            None,
            "A sentence much longer than the label",
            &[[0.0, 0.0, 10.0, 10.0]],
        )],
    );
    let mut a = page(W, H);
    fill(&mut a, [0, 0, 10, 10], BLUE);
    let d = describe_pair(&page(W, H), &a, Some(&r), Some(&r), &[]);
    assert_eq!(d.elements[0].label, "\"A sentence much longer…\"");
}

#[test]
fn the_description_serializes_in_camel_case() {
    let (mut a, mut b) = (page(W, H), page(W, H));
    fill(&mut a, [20, 20, 40, 20], BLUE);
    fill(&mut b, [20, 20, 40, 20], DARK_BLUE);
    let r = button();
    let v = serde_json::to_value(describe_pair(&a, &b, Some(&r), Some(&r), &[])).unwrap();
    assert_eq!(v["colourCoverage"], 1.0);
    assert_eq!(v["elements"][0]["geometry"], "same");
    assert_eq!(v["elements"][0]["of"], "element");
    assert_eq!(v["ink"]["kind"], "colour");
    assert!(v.get("sizeChanged").is_none());
}

/// shape.mjs's cases: a recolour is colour; content added past 20 px is shape.
#[test]
fn the_ink_test_matches_shape_mjs() {
    let (mut a, mut b) = (page(W, H), page(W, H));
    fill(&mut a, [20, 20, 40, 20], BLUE);
    fill(&mut b, [20, 20, 40, 20], DARK_BLUE);
    let ink = shape::classify((&a, W, H), (&b, W, H));
    assert_eq!(ink.reason, "content in place; colour only");
    assert_eq!(
        (ink.added, ink.removed, ink.ink_px),
        (Some(0), Some(0), Some(800))
    );
    fill(&mut b, [80, 50, 5, 5], BLUE);
    let ink = shape::classify((&a, W, H), (&b, W, H));
    assert_eq!(ink.kind, shape::Kind::Shape);
    assert_eq!(
        ink.reason,
        "25 px of content added, 0 removed (3.13% of the ink)"
    );
}

/// A `w × h` page of pseudo-random colours at one luminance (128; at most 65,536 colours), so every
/// pixel is flat and nearly every changed pixel is its own colour pair: the worst case for
/// clustering.
fn many_colours(w: usize, h: usize, seed: u64) -> Vec<u8> {
    let mut d = vec![255u8; w * h * 4];
    let mut s = seed;
    for px in d.as_chunks_mut::<4>().0 {
        s = s
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        let (r, b) = ((s >> 33) as u8, (s >> 45) as u8);
        let g = ((128.0 - 0.299 * r as f64 - 0.114 * b as f64) / 0.587).round();
        px[..3].copy_from_slice(&[r, g.clamp(0.0, 255.0) as u8, b]);
    }
    d
}

#[test]
fn clustering_stops_at_its_caps() {
    let (w, h) = (256, 256);
    let (a, b) = (many_colours(w, h, 1), many_colours(w, h, 2));
    let mask: Vec<u8> = a
        .chunks(4)
        .zip(b.chunks(4))
        .map(|(p, q)| u8::from(p != q))
        .collect();
    let sw = colour::swaps(&mask, (&a, w, h), (&b, w, h));
    // Every changed pixel is flat.
    assert_eq!(sw.flat_px, mask.iter().filter(|&&v| v != 0).count());
    assert_eq!(sw.clusters, colour::MAX_CLUSTERS);
    // The buckets past the caps count in otherShare.
    assert!(sw.other_share > 0.5, "{}", sw.other_share);
    assert_eq!(r3(sw.coverage + sw.other_share), 1.0);
}

/// The time bound on a capture of realistic size, in the worst case for clustering. Run it with
/// `cargo test --release -p pxsig-core -- --ignored describe_is_bounded`.
#[test]
#[ignore = "a timing check: run in release mode"]
fn describe_is_bounded_on_a_large_many_colour_capture() {
    let (w, h) = (1280, 4000);
    let (a, b) = (many_colours(w, h, 1), many_colours(w, h, 2));
    let m = Member {
        base: (&a, w, h),
        cur: (&b, w, h),
        base_record: None,
        cur_record: None,
        masks: &[],
    };
    let t = std::time::Instant::now();
    let d = describe(&m, &Params::default());
    let ms = t.elapsed().as_millis();
    eprintln!("describe {w}×{h}: {ms} ms, {} changed px", d.changed_px);
    assert_eq!(d.flat_px, d.changed_px);
    assert!(ms < 10_000, "{ms} ms");
}

/// shape.mjs reads its background at pixel 2w + 2; an image with fewer pixels has no ink.
#[test]
fn the_ink_test_on_an_image_too_small_for_a_background() {
    let (a, b) = (vec![0u8; 3 * 2 * 4], vec![255u8; 3 * 2 * 4]);
    let ink = shape::classify((&a, 3, 2), (&b, 3, 2));
    assert_eq!(ink.reason, "content in place; colour only");
    assert_eq!(ink.ink_px, Some(0));
}
