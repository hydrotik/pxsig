//! Two members' descriptions, compared: conditions (b) to (f) of the verdict. (a), whether every
//! member changed, is the verdict's own.
//!
//! - **colours** (b): each cluster with at least [`MATCH_SHARE`] at one member has a counterpart at
//!   the other, within [`CLUSTER_DELTA_E`] on both its old and its new colour, and the weighted
//!   Jaccard index of the two cluster sets is at least [`MIN_JACCARD`];
//! - **elements** (c): an element that changed at both has the same geometry class, the same
//!   dominant colour cluster, and the same colour parts (each part of [`MIN_ELEMENT_PX`] or more at
//!   one has a part within [`CLUSTER_DELTA_E`] at the other: a border recoloured at one width
//!   differs); an element that changed at one and is drawn unchanged at the other differs; an
//!   element the other draws nothing like (no element of its tag) is neutral ("not here"); one the
//!   other may draw under another path (an element of its tag, but not one matched by id or name)
//!   is unmatched, and the verdict cannot be `same`.
//!
//! Elements are matched across members by id (a key, else tag and path), checked against their
//! names (tag and text) when both have one, else by a name only one element at the other member
//! has. The path is the element's place in the tree, which shifts when a width renders other
//! siblings: an element with no text and no key is matched by path only, and one whose path
//! shifted is unmatched, never "not here".
//! - **text** (d): the width-independent text changes are the same multiset;
//! - **reflow** (e): both reflow or neither does;
//! - **kind** (f): both are colour, or both shape.
//!
//! Text and reflow are compared only when both members have both records.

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

/// Whether two elements' names agree, where both have one.
fn names_agree(e: &ElementChange, f: &ElementChange) -> bool {
    match (&e.name, &f.name) {
        (Some(p), Some(q)) => p == q,
        _ => true,
    }
}

/// The same element among `d`'s changed ones: by id (names agreeing), else by a name only one item
/// at `d` has.
pub(crate) fn find<'a>(d: &'a Description, e: &ElementChange) -> Option<&'a ElementChange> {
    let by_id = significant(d).find(|f| f.id == e.id && names_agree(e, f));
    let unique = |n: &String| d.present.names.get(n) == Some(&1);
    by_id.or_else(|| {
        e.name
            .as_ref()
            .filter(|n| unique(n))
            .and_then(|n| significant(d).find(|f| f.name.as_ref() == Some(n)))
    })
}

/// Whether a member's records draw an element.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Drawn {
    /// Matched by id (names agreeing) or by a unique name.
    Yes,
    /// Nothing of its tag is drawn.
    No,
    /// Something of its tag is drawn but none matches: it may be there under another path.
    Unmatched,
}

pub(crate) fn drawn(d: &Description, e: &ElementChange) -> Drawn {
    let by_id = d
        .present
        .ids
        .get(&e.id)
        .is_some_and(|n| match (n, &e.name) {
            (Some(p), Some(q)) => p == q,
            _ => true,
        });
    let by_name = e
        .name
        .as_ref()
        .is_some_and(|n| d.present.names.get(n) == Some(&1));
    if by_id || by_name {
        Drawn::Yes
    } else if d.present.tags.contains(&e.tag) {
        Drawn::Unmatched
    } else {
        Drawn::No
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

/// The first way `b`'s element changes differ from `a`'s, said of `b`.
fn elements(a: &Description, b: &Description, map: &[Option<usize>]) -> Option<String> {
    for e in significant(a) {
        match find(b, e) {
            Some(f) => {
                if class(e.geometry) != class(f.geometry) {
                    return Some(format!("{} {}", f.label, say::geometry(f.geometry)));
                }
                if e.colour.and_then(|i| map.get(i).copied().flatten()) != f.colour
                    || !same_parts(e, f)
                {
                    return Some(format!("{} in other colours", f.label));
                }
            }
            None if drawn(b, e) == Drawn::Yes => {
                return Some(format!("{} unchanged", e.label));
            }
            None => {}
        }
    }
    significant(b)
        .find(|f| find(a, f).is_none() && drawn(a, f) == Drawn::Yes)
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
