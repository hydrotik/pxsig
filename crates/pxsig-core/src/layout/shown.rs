//! What is recorded at only one of two widths: shown or hidden for sure, or unclear.

use std::collections::BTreeSet;
use std::fmt::Write as _;
use std::ops::Bound::{Excluded, Included};

use super::{Item, Layout, ALWAYS_PAINTED, EDGE_PX, LISTED};

/// The outermost items only one side has, by how sure they are.
#[derive(Default)]
struct Only<'a> {
    sure: Vec<&'a Item>,
    /// A textless painted box: its paint may have changed instead.
    paint: Vec<&'a Item>,
    /// At the frame's edge: the frame may have clipped it away instead.
    edge: Vec<&'a Item>,
}

/// `label, label, label and N more`.
fn listed(labels: &[&str]) -> String {
    let mut s = labels
        .iter()
        .take(LISTED)
        .copied()
        .collect::<Vec<_>>()
        .join(", ");
    if labels.len() > LISTED {
        let _ = write!(s, " and {} more", labels.len() - LISTED);
    }
    s
}

/// The outermost items only `x` has, in id order, split into those surely shown or hidden and
/// those something else can also explain: a painted box with no text or icon of its own that
/// appeared or went (its paint may have changed), or an item whose box ends at the frame's right
/// or bottom edge while `y`'s record dropped runs outside the frame or a clip (the frame may have
/// clipped it away there). An element-mode frame ends where its content ends, so an item at the
/// edge alone says nothing.
fn only_in<'a>(x: &'a Layout, y: &Layout) -> Only<'a> {
    let only: Vec<&Item> = x
        .items
        .iter()
        .filter(|(id, _)| !y.items.contains_key(*id))
        .map(|(_, it)| it)
        .collect();
    let at_edge = |it: &Item| {
        y.dropped
            && x.frame.is_some_and(|f| {
                it.bx[0] + it.bx[2] >= f.w - EDGE_PX || it.bx[1] + it.bx[3] >= f.h - EDGE_PX
            })
    };
    // In the record whatever its colour (a run, or an svg, img, canvas or video), and clear of the
    // frame's edge.
    let kept: BTreeSet<&str> = only
        .iter()
        .filter(|it| {
            it.tag
                .as_deref()
                .is_none_or(|t| ALWAYS_PAINTED.contains(&t))
                && !at_edge(it)
        })
        .map(|it| it.path.as_str())
        .collect();
    // A kept item inside `p`: paths from `p/` up to `p0` (`0` follows `/`).
    let holds_kept = |p: &str| {
        let (lo, hi) = (format!("{p}/"), format!("{p}0"));
        kept.range::<str, _>((Included(lo.as_str()), Excluded(hi.as_str())))
            .next()
            .is_some()
    };
    let sure_paths: BTreeSet<&str> = only
        .iter()
        .map(|it| it.path.as_str())
        .filter(|p| kept.contains(p) || holds_kept(p))
        .collect();
    let all: BTreeSet<&str> = only.iter().map(|it| it.path.as_str()).collect();
    let within =
        |p: &str, set: &BTreeSet<&str>| p.match_indices('/').any(|(i, _)| set.contains(&p[..i]));
    let mut out = Only::default();
    for it in &only {
        let p = it.path.as_str();
        if sure_paths.contains(p) {
            if !within(p, &sure_paths) {
                out.sure.push(*it);
            }
        } else if !within(p, &all) {
            if at_edge(it) {
                out.edge.push(*it);
            } else {
                out.paint.push(*it);
            }
        }
    }
    out
}

/// Tag and string of the items only `x` has, sorted.
fn keys<'a>(x: &'a Layout, y: &Layout) -> Vec<(Option<&'a str>, Option<&'a str>)> {
    let mut k: Vec<_> = x
        .items
        .iter()
        .filter(|(id, _)| !y.items.contains_key(*id))
        .map(|(_, it)| (it.tag.as_deref(), it.s.as_deref()))
        .collect();
    k.sort_unstable();
    k
}

fn labels<'a>(items: &[&'a Item]) -> Vec<&'a str> {
    items.iter().map(|it| it.label.as_str()).collect()
}

/// The items only the narrower width `a` has (hidden as the width grows) and only `b` has
/// (shown), as sure lines in `what` and the rest in `unclear`. When the items hidden and shown are
/// the same (tag and string, as multisets), the DOM may only have changed before them (an element
/// that draws nothing inserted, which shifts the paths after it): that is unclear too.
pub(super) fn shown_and_hidden(
    a: &Layout,
    b: &Layout,
    what: &mut Vec<String>,
    unclear: &mut Vec<String>,
) {
    let (gone, came) = (keys(a, b), keys(b, a));
    let (hidden, shown) = (only_in(a, b), only_in(b, a));
    if !gone.is_empty() && gone == came {
        let mut all = hidden.sure.clone();
        all.extend(&hidden.paint);
        all.extend(&hidden.edge);
        unclear.push(format!(
            "hidden and shown again at other paths (the DOM may only have changed before them): {}",
            listed(&labels(&all))
        ));
        return;
    }
    for (word, o) in [("hidden", &hidden), ("shown", &shown)] {
        if !o.sure.is_empty() {
            what.push(format!("{word}: {}", listed(&labels(&o.sure))));
        }
        if !o.paint.is_empty() {
            let l = listed(&labels(&o.paint));
            unclear.push(format!("{word} (or only its paint changed): {l}"));
        }
        if !o.edge.is_empty() {
            let l = listed(&labels(&o.edge));
            unclear.push(format!(
                "{word} at the frame's edge (or clipped by it): {l}"
            ));
        }
    }
}
