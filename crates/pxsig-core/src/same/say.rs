//! The verdict's sentences: plain, short and built only from the descriptions.

use super::agree::{class, significant};
use super::{Description, Geometry, Kind, Reflow, TextChange};

/// `a`, `a and b`, `a, b and c`.
pub(crate) fn join(xs: &[&str]) -> String {
    match xs {
        [] => String::new(),
        [x] => (*x).to_string(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

pub(crate) fn kind(k: Kind) -> &'static str {
    match k {
        Kind::Colour => "colour",
        Kind::Shape => "shape",
    }
}

/// An element's geometry as a verb: `moved`, `resized`, `added`, `removed`, or `changed`.
pub(crate) fn geometry(g: Geometry) -> &'static str {
    match class(g) {
        "same" => "changed",
        c => c,
    }
}

/// `"Save changes" wraps to 2 lines`, or `no reflow`.
pub(crate) fn reflow(r: &[Reflow]) -> String {
    match r.first() {
        None => "no reflow".into(),
        Some(r) => format!(
            "\"{}\" wraps to {} line{}",
            r.s,
            r.lines_after,
            if r.lines_after == 1 { "" } else { "s" }
        ),
    }
}

fn text(t: &TextChange) -> String {
    let q = |s: &Option<String>| format!("\"{}\"", s.as_deref().unwrap_or(""));
    match t.kind {
        crate::text::ChangeKind::Copy => format!("{} → {}", q(&t.was), q(&t.now)),
        crate::text::ChangeKind::Added => format!("{} added", q(&t.s)),
        crate::text::ChangeKind::Removed => format!("{} removed", q(&t.s)),
        _ if t.facts.is_empty() => format!("{} restyled", q(&t.s)),
        _ => format!("{} restyled ({})", q(&t.s), t.facts.join(", ")),
    }
}

/// `b`'s colours where they differ from `a`'s: its largest cluster with no counterpart in `a`;
/// else `a`'s largest with none in `b`; else the clusters match but their shares do not.
pub(crate) fn other_colours(a: &Description, b: &Description, map: &[Option<usize>]) -> String {
    let matched: Vec<usize> = map.iter().flatten().copied().collect();
    if let Some(s) = (0..b.colours.len())
        .find(|j| !matched.contains(j))
        .map(|j| &b.colours[j])
    {
        return format!("other colours ({}→{})", s.from, s.to);
    }
    match a.colours.iter().zip(map).find(|(_, m)| m.is_none()) {
        Some((s, _)) => format!("no {}→{} here", s.from, s.to),
        None => "the same colours in other shares".into(),
    }
}

/// One member's change in a phrase: its first text change, else its main colour swap on its most
/// changed element, else that element's geometry.
pub(crate) fn summary(d: &Description) -> String {
    let top = significant(d).next();
    if let Some(t) = d.text.as_ref().and_then(|t| t.changes.first()) {
        return text(t);
    }
    match (d.kind, d.colours.first(), top) {
        (Kind::Colour, Some(s), Some(e)) => format!("{}→{} on {}", s.from, s.to, e.label),
        (Kind::Colour, Some(s), None) => format!("{}→{}", s.from, s.to),
        (_, _, Some(e)) => format!("{} {}", e.label, geometry(e.geometry)),
        _ => format!("{} change, {} px", kind(d.kind), d.changed_px),
    }
}
