//! Arrangement: for each DOM parent, how its consecutive child subtrees that hold recorded items
//! sit relative to each other.
//!
//! A child subtree's box is the box around its items. Two consecutive subtrees are `beside` when
//! their vertical overlap is at least half the shorter one's height (`reversed` when the later one
//! is on the left), `over` when they also overlap horizontally by half, and otherwise `below` or
//! `above`. Every parent with two or more such subtrees is arranged. A parent whose content may
//! flow like a paragraph is marked `flow`: one with a text node of its own (inline content, or a
//! flex row with a stray text node), or with a child subtree that holds only runs longer than
//! [`super::SHORT_CHARS`] and no painted element. Boxes alone cannot tell such a re-flow from a
//! row turning into a column, so a change in a `flow` group is unclear, never "no change".
//!
//! A relation whose overlap is within [`EDGE`] of a threshold, or whose centres are within a pixel,
//! is not clear: a change to or from it is reported as unclear, never as a layout change.

use std::collections::BTreeMap;

use super::{union, Item};
use crate::text::TextBox;

/// How close to the half-overlap threshold a ratio is still unclear.
const EDGE: f64 = 0.1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Rel {
    Beside,
    Reversed,
    Below,
    Above,
    Over,
}

impl Rel {
    fn word(self) -> &'static str {
        match self {
            Rel::Beside => "beside",
            Rel::Reversed => "beside reversed",
            Rel::Below => "below",
            Rel::Above => "above",
            Rel::Over => "overlapping",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Step {
    pub rel: Rel,
    /// Not at the edge of a threshold.
    pub clear: bool,
}

/// One parent's arrangement on both sides.
#[derive(Debug, Clone)]
pub(crate) struct Group {
    pub label: String,
    /// Its content may flow like a paragraph.
    pub flow: bool,
    pub a: Vec<Step>,
    pub b: Vec<Step>,
}

/// A path segment, in DOM order: a shadow root, then elements, then text nodes (elements and text
/// nodes are counted apart, so their order between each other is not known; it is the same on
/// both sides, which is all a comparison needs).
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
enum Seg<'a> {
    Shadow,
    El(u64),
    Text(u64),
    Other(&'a str),
}

fn seg(s: &str) -> Seg<'_> {
    if s == "^" {
        return Seg::Shadow;
    }
    if let Some(n) = s.strip_prefix('#').and_then(|n| n.parse().ok()) {
        return Seg::Text(n);
    }
    s.parse().map_or(Seg::Other(s), Seg::El)
}

#[derive(Default)]
struct Child {
    a: Vec<TextBox>,
    b: Vec<TextBox>,
    element: bool,
    /// Holds a run of at most [`super::SHORT_CHARS`] characters.
    short: bool,
    /// The label of its outermost item (an element before a run at the same depth), with that
    /// rank: (depth, is a run, path).
    label: Option<((usize, bool, String), String)>,
}

/// The relation of `q` to `p`, `p` first in DOM order.
fn relation(p: TextBox, q: TextBox) -> Step {
    let overlap = |p0: f64, p1: f64, q0: f64, q1: f64| (p1.min(q1) - p0.max(q0)).max(0.0);
    let v = overlap(p[1], p[1] + p[3], q[1], q[1] + q[3]) / p[3].min(q[3]).max(1e-9);
    let h = overlap(p[0], p[0] + p[2], q[0], q[0] + q[2]) / p[2].min(q[2]).max(1e-9);
    let near = |r: f64| (r - 0.5).abs() < EDGE;
    let dx = (q[0] + q[2] / 2.0) - (p[0] + p[2] / 2.0);
    let dy = (q[1] + q[3] / 2.0) - (p[1] + p[3] / 2.0);
    if v >= 0.5 && h >= 0.5 {
        Step {
            rel: Rel::Over,
            clear: !near(v) && !near(h),
        }
    } else if v >= 0.5 {
        Step {
            rel: if dx >= 0.0 {
                Rel::Beside
            } else {
                Rel::Reversed
            },
            clear: !near(v) && !near(h) && dx.abs() >= 1.0,
        }
    } else {
        Step {
            rel: if dy >= 0.0 { Rel::Below } else { Rel::Above },
            clear: !near(v) && dy.abs() >= 1.0,
        }
    }
}

/// The arrangement of items present on both sides (`(a, b)` pairs with the same path), by parent
/// path. A fingerprint passes each item as both sides.
pub(crate) fn arrange(pairs: &[(&Item, &Item)]) -> BTreeMap<String, Group> {
    let mut parents: BTreeMap<&str, BTreeMap<Seg<'_>, Child>> = BTreeMap::new();
    let mut labels: BTreeMap<&str, &str> = BTreeMap::new();
    for (x, y) in pairs {
        let path = x.path.as_str();
        if x.tag.is_some() {
            labels.insert(path, x.label.as_str());
        }
        let short = x.s.is_some() && x.short() && y.short();
        let mut start = 0;
        loop {
            let end = path[start..].find('/').map_or(path.len(), |i| start + i);
            let prefix = if start == 0 { "" } else { &path[..start - 1] };
            let c = parents
                .entry(prefix)
                .or_default()
                .entry(seg(&path[start..end]))
                .or_default();
            c.a.push(x.bx);
            c.b.push(y.bx);
            c.element |= x.tag.is_some();
            c.short |= short;
            let rank = (path.matches('/').count(), x.tag.is_none(), path.to_string());
            if c.label.as_ref().is_none_or(|(r, _)| rank < *r) {
                c.label = Some((rank, x.label.clone()));
            }
            if end == path.len() {
                break;
            }
            start = end + 1;
        }
    }
    let mut out = BTreeMap::new();
    for (prefix, children) in parents {
        let kept: Vec<&Child> = children.values().collect();
        let flow = children.keys().any(|k| matches!(k, Seg::Text(_)))
            || kept.iter().any(|c| !c.element && !c.short);
        if kept.len() < 2 {
            continue;
        }
        let steps = |side: fn(&Child) -> &Vec<TextBox>| -> Vec<Step> {
            kept.windows(2)
                .map(|w| relation(union(side(w[0])), union(side(w[1]))))
                .collect()
        };
        let label = match labels.get(prefix) {
            Some(l) => (*l).to_string(),
            None => format!(
                "the group of {}",
                kept[0].label.as_ref().map_or("?", |(_, l)| l.as_str())
            ),
        };
        out.insert(
            prefix.to_string(),
            Group {
                label,
                flow,
                a: steps(|c| &c.a),
                b: steps(|c| &c.b),
            },
        );
    }
    out
}

/// A sequence of relations, runs folded: `beside ×3, below`.
pub(crate) fn say(steps: &[Step]) -> String {
    let mut out: Vec<String> = Vec::new();
    let mut i = 0;
    while i < steps.len() {
        let r = steps[i].rel;
        let n = steps[i..].iter().take_while(|s| s.rel == r).count();
        out.push(if n > 1 {
            format!("{} ×{n}", r.word())
        } else {
            r.word().to_string()
        });
        i += n;
    }
    out.join(", ")
}
