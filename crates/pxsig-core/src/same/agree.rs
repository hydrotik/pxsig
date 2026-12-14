//! Two members' descriptions, compared: conditions (b) to (f) of the verdict. (a), whether every
//! member changed, is the verdict's own.
//!
//! - **colours** (b): each cluster with at least [`MATCH_SHARE`] at one member has a counterpart at
//!   the other, within [`CLUSTER_DELTA_E`] on both its old and its new colour, and the weighted
//!   Jaccard index of the two cluster sets is at least [`MIN_JACCARD`];
//! - **elements** (c): an element that changed at both has the same geometry class, the same
//!   dominant colour cluster, and the same colour parts (each part of [`MIN_ELEMENT_PX`] or more at
//!   one has a part within [`CLUSTER_DELTA_E`] at the other: a border recoloured at one width
//!   differs); an element that changed at one and is drawn unchanged at the other differs;
//! - **text** (d): the width-independent text changes are the same multiset;
//! - **reflow** (e): both reflow or neither does;
//! - **kind** (f): both are colour, or both shape.
//!
//! Text and reflow are compared only when both members have both records.
//!
//! **Matching an element across members** ([`matching`]) is by identity only, never by its path
//! (a DOM index, which shifts when a width renders other siblings, recorded or not): a run's key,
//! else its name (the tag and its text; a run's tag is `#text<tag>`, the tag of the element
//! holding it). The path is used only to refuse: when the element's own place at the other member
//! holds another name, its text may have moved to another element there, and it is unmatched.
//! Otherwise it is unambiguous when the other member draws exactly one item with that name and its
//! box is consistent (heights within [`BOX_SLACK`], widths within it
//! or the same share of the frame within [`FRAME_SHARE`]; boxes are the baselines'). An element
//! whose tag the other member does not draw at all is "not here" (neutral). Every other case (no
//! key and no text, no item with its name while its tag is drawn, several, an inconsistent box) is
//! unmatched, and the verdict is `unsure`: it never guesses.

use serde::Serialize;

use super::colour::CLUSTER_DELTA_E;
use super::{say, Description, ElementChange, Geometry, Part, Swap};
use crate::color::{delta_e00, lab};

/// The share a cluster needs at one member for its counterpart to be required at the other.
pub const MATCH_SHARE: f64 = 0.10;
/// The smallest weighted Jaccard index of two members' cluster sets that are the same.
pub const MIN_JACCARD: f64 = 0.8;
/// The changed pixels an element (or one colour part of it) needs to count as changed when its
/// geometry did not change. It is absolute, so a change of this size or more in an element is not
/// hidden by a large change elsewhere in the capture; a smaller one is not compared. Element
/// pixels include anti-aliased ones, so a run re-rasterised at one width counts as changed there
/// (a `different`, the safe side).
pub const MIN_ELEMENT_PX: usize = 16;

/// What differs about a member.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Differ {
    /// It passed while others changed.
    Unchanged,
    Colours,
    Elements,
    Text,
    Reflow,
    Kind,
}

/// `#RRGGBB` → CIELAB (black for anything else; the colours are ours, always `#RRGGBB`).
fn hex_lab(s: &str) -> [f64; 3] {
    let v = u32::from_str_radix(s.trim_start_matches('#'), 16).unwrap_or(0);
    lab([(v >> 16) as u8, (v >> 8) as u8, v as u8])
}

/// The geometry class: `same`, `moved`, `resized`, `added` or `removed`.
pub fn class(g: Geometry) -> &'static str {
    match g {
        Geometry::Same => "same",
        Geometry::Moved { .. } => "moved",
        Geometry::Resized { .. } => "resized",
        Geometry::Added => "added",
        Geometry::Removed => "removed",
    }
}

/// Match `b`'s clusters to `a`'s: for each of `a`'s, largest first, the nearest unused one of `b`'s
/// within the cluster distance on both colours. Whether the sets are the same, and the match.
pub(crate) fn colours(a: &[Swap], b: &[Swap]) -> (bool, Vec<Option<usize>>) {
    let lb: Vec<_> = b
        .iter()
        .map(|s| (hex_lab(&s.from), hex_lab(&s.to)))
        .collect();
    let mut used = vec![false; b.len()];
    let mut map = vec![None; a.len()];
    for (i, s) in a.iter().enumerate() {
        let (f, t) = (hex_lab(&s.from), hex_lab(&s.to));
        let near = lb
            .iter()
            .enumerate()
            .filter(|&(j, _)| !used[j])
            .map(|(j, &(g, u))| (j, delta_e00(f, g), delta_e00(t, u)))
            .filter(|&(_, d1, d2)| d1 <= CLUSTER_DELTA_E && d2 <= CLUSTER_DELTA_E)
            .min_by(|p, q| (p.1 + p.2).total_cmp(&(q.1 + q.2)));
        if let Some((j, ..)) = near {
            used[j] = true;
            map[i] = Some(j);
        }
    }
    let required = |s: &Swap, matched: bool| matched || s.share < MATCH_SHARE;
    let covered = a.iter().zip(&map).all(|(s, m)| required(s, m.is_some()))
        && b.iter().zip(&used).all(|(s, &u)| required(s, u));
    let (mut lo, mut hi) = (0.0, 0.0);
    for (i, s) in a.iter().enumerate() {
        match map[i] {
            Some(j) => {
                lo += s.share.min(b[j].share);
                hi += s.share.max(b[j].share);
            }
            None => hi += s.share,
        }
    }
    hi += b
        .iter()
        .zip(&used)
        .filter(|(_, &u)| !u)
        .map(|(s, _)| s.share)
        .sum::<f64>();
    let jaccard = if hi == 0.0 { 1.0 } else { lo / hi };
    (covered && jaccard >= MIN_JACCARD, map)
}

/// The elements that count as changed at a member, most changed pixels first.
pub(crate) fn significant(d: &Description) -> impl Iterator<Item = &ElementChange> {
    d.elements
        .iter()
        .filter(|e| e.geometry != Geometry::Same || e.px >= MIN_ELEMENT_PX)
}

/// The most two matched boxes' heights (and, for a fixed-width element, widths) may differ, px.
pub const BOX_SLACK: f64 = 1.0;
/// The most two matched boxes' shares of their frames' widths may differ (a fluid element).
pub const FRAME_SHARE: f64 = 0.1;

/// An element changed at one member, found at another.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum Match<'a> {
    /// Exactly one consistent item with its identity: changed there too (`Some`) or not (`None`).
    One(Option<&'a ElementChange>),
    /// Nothing of its tag is drawn there.
    NotHere,
    /// No unambiguous match, and why.
    Unmatched(&'static str),
}

/// Whether two boxes can be the same element in frames `wa` and `wb` wide.
fn consistent(a: Option<[f64; 4]>, wa: usize, b: Option<[f64; 4]>, wb: usize) -> bool {
    let (Some(a), Some(b)) = (a, b) else {
        return false;
    };
    let share = |x: f64, w: usize| x / w.max(1) as f64;
    (a[3] - b[3]).abs() <= BOX_SLACK
        && ((a[2] - b[2]).abs() <= BOX_SLACK
            || (share(a[2], wa) - share(b[2], wb)).abs() <= FRAME_SHARE)
}

/// Find `e`, changed at a member whose frame is `ew` wide, at member `d`.
pub(crate) fn matching<'a>(d: &'a Description, e: &ElementChange, ew: usize) -> Match<'a> {
    let tag_drawn = d.present.tags.contains(&e.tag);
    let Some(name) = &e.name else {
        return if tag_drawn {
            Match::Unmatched("no key or text to match it by")
        } else {
            Match::NotHere
        };
    };
    match d
        .present
        .named
        .get(name)
        .map(Vec::as_slice)
        .unwrap_or_default()
    {
        [] if !tag_drawn => Match::NotHere,
        [] => Match::Unmatched("nothing with its text"),
        // The element's own place holds another name here: its text moved to another element
        // (a responsive label), so the one with its text may not be it.
        [_] if d.present.ids.get(&e.id).is_some_and(|n| n != &e.name) => {
            Match::Unmatched("its place holds other text")
        }
        [c] if consistent(e.bx, ew, c.bx, d.width) => {
            Match::One(significant(d).find(|f| f.id == c.id))
        }
        [_] => Match::Unmatched("its box differs"),
        _ => Match::Unmatched("several with its text"),
    }
}

/// Two parts with the same colours.
fn near(p: &Part, q: &Part) -> bool {
    delta_e00(hex_lab(&p.from), hex_lab(&q.from)) <= CLUSTER_DELTA_E
        && delta_e00(hex_lab(&p.to), hex_lab(&q.to)) <= CLUSTER_DELTA_E
}

/// Each part of `MIN_ELEMENT_PX` or more on one side has a counterpart on the other.
fn same_parts(e: &ElementChange, f: &ElementChange) -> bool {
    let covered = |a: &[Part], b: &[Part]| {
        a.iter()
            .filter(|p| p.px >= MIN_ELEMENT_PX)
            .all(|p| b.iter().any(|q| near(p, q)))
    };
    covered(&e.parts, &f.parts) && covered(&f.parts, &e.parts)
}

/// The first way `b`'s element changes differ from `a`'s, said of `b`. Unmatched elements are
/// not compared here: they make the verdict unsure.
fn elements(a: &Description, b: &Description, map: &[Option<usize>]) -> Option<String> {
    for e in significant(a) {
        match matching(b, e, a.width) {
            Match::One(Some(f)) => {
                if class(e.geometry) != class(f.geometry) {
                    return Some(format!("{} {}", f.label, say::geometry(f.geometry)));
                }
                if e.colour.and_then(|i| map.get(i).copied().flatten()) != f.colour
                    || !same_parts(e, f)
                {
                    return Some(format!("{} in other colours", f.label));
                }
            }
            Match::One(None) => return Some(format!("{} unchanged", e.label)),
            Match::NotHere | Match::Unmatched(_) => {}
        }
    }
    significant(b)
        .find(|f| matching(a, f, b.width) == Match::One(None))
        .map(|f| format!("{} changed only here", f.label))
}

/// How `b` differs from `a`, said of `b`: each condition that fails, with a phrase.
pub(crate) fn differ(a: &Description, b: &Description) -> Vec<(Differ, String)> {
    let mut out = Vec::new();
    let (same, map) = colours(&a.colours, &b.colours);
    if !same {
        out.push((Differ::Colours, say::other_colours(a, b, &map)));
    }
    if let Some(p) = elements(a, b, &map) {
        out.push((Differ::Elements, p));
    }
    if let (Some(ta), Some(tb)) = (&a.text, &b.text) {
        if ta.changes != tb.changes {
            out.push((Differ::Text, "other text changes".into()));
        }
        if ta.reflow.is_empty() != tb.reflow.is_empty() {
            out.push((Differ::Reflow, say::reflow(&tb.reflow)));
        }
    }
    if a.kind != b.kind {
        out.push((Differ::Kind, format!("{} change", say::kind(b.kind))));
    }
    out
}
