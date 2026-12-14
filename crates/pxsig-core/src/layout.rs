//! Layout fingerprints for the breakpoint sweep: what a story's layout is at one width, from its
//! text record (`<id>.boxes.json`) alone, and whether the layouts at two neighbouring widths of one
//! sweep differ. No pixels and no styles are read, so a colour change never changes a fingerprint.
//!
//! The fingerprint is discrete, so fluid change (a box growing with the width, a paragraph
//! re-wrapping) does not count:
//! 1. **items**: the recorded elements (`tag path`) and text runs (path and string);
//! 2. **arrangement** (`arrange`): for each DOM parent, the relation between its consecutive child
//!    subtrees that hold recorded items: beside (in DOM order or reversed), below, above or
//!    overlapping;
//! 3. **wrap of short labels**: a run of at most [`SHORT_CHARS`] characters on one line or on two
//!    or more. Longer runs re-wrap at every width and are left out;
//! 4. **overflow**: the frame wider than the sweep's width, or text outside the frame.
//!
//! Element identity is the DOM path, so compare only neighbouring widths of one sweep: the same
//! page and story, resized by small steps, where a path changes only when the tree changes (itself
//! a layout change). Across stories, modes or a changed story's renders, paths say nothing; a
//! stored breakpoint is matched by what changed and where ([`match_breakpoints`]), never by path. When the records cannot tell (a record cut at the cap, content in iframes, a
//! painted box that a colour change alone can add or drop, a relation at the edge of its
//! threshold), [`compare`] says `unsure` instead of guessing. It informs and never decides.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::ops::Bound::{Excluded, Included};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::text::{quoted, Element, Run, TextBox};

mod arrange;
mod breakpoints;

pub use breakpoints::{match_breakpoints, Breakpoint, Finding};

/// The longest run, in characters (trimmed), whose wrap counts.
pub const SHORT_CHARS: usize = 40;
/// How far the frame may be wider than the width before it overflows, px.
const EDGE_PX: f64 = 0.5;
/// Labels listed in one line of evidence before "and N more".
const LISTED: usize = 3;
/// Tags the record keeps whatever their colour: one only on one side was shown or hidden.
const ALWAYS_PAINTED: [&str; 4] = ["svg", "img", "canvas", "video"];

/// The screenshot's box.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct Frame {
    pub w: f64,
    pub h: f64,
}

/// What the record left out, by why (the counts this module reads).
#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Skipped {
    pub iframes: u64,
    pub closed_shadow: u64,
    pub off_frame: u64,
}

/// A text record, version 1 (`packages/pxsig/src/types/text.d.ts`), with the fields a layout
/// reads.
#[derive(Debug, Clone, Deserialize)]
pub struct Record {
    pub v: u32,
    #[serde(default)]
    pub frame: Option<Frame>,
    #[serde(default)]
    pub runs: Vec<Run>,
    #[serde(default)]
    pub elements: Vec<Element>,
    #[serde(default)]
    pub skipped: Skipped,
    #[serde(default)]
    pub truncated: bool,
}

impl Record {
    /// A text record from its JSON: version 1. A run without a box draws nothing and is left out.
    pub fn parse(bytes: &[u8]) -> Result<Self, String> {
        let mut r: Self =
            serde_json::from_slice(bytes).map_err(|e| format!("not a text record: {e}"))?;
        if r.v != 1 {
            return Err(format!("text record version {} is not supported", r.v));
        }
        r.runs.retain(|run| !run.boxes.is_empty());
        Ok(r)
    }
}

/// One recorded element or text run.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Item {
    pub path: String,
    /// The element's tag; `None` for a run.
    pub tag: Option<String>,
    /// The run's string.
    pub s: Option<String>,
    pub label: String,
    /// The box around its boxes.
    pub bx: TextBox,
    /// Lines a run is on (1 for an element).
    pub lines: usize,
}

impl Item {
    /// A run whose wrap counts.
    fn short(&self) -> bool {
        self.s
            .as_deref()
            .is_some_and(|s| s.trim().chars().count() <= SHORT_CHARS)
    }
}

/// The layout at one width.
#[derive(Debug, Clone)]
pub struct Layout {
    /// The sweep's width, px, when the caller gave it.
    pub width: Option<f64>,
    /// By id: `tag path` for an element, the path for a run.
    items: BTreeMap<String, Item>,
    overflow: bool,
    off_frame: bool,
    /// What the record could not see.
    unseen: Vec<String>,
    truncated: bool,
}

/// What a fingerprint says about one width.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fingerprint {
    /// sha256 of the canonical fingerprint, first 16 hex characters.
    pub hash: String,
    pub items: usize,
    /// Parents with two or more arranged children.
    pub groups: usize,
    /// Short runs on two or more lines.
    pub wrapped: usize,
    pub overflow: bool,
    pub off_frame: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub truncated: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Verdict {
    Same,
    Different,
    Unsure,
}

/// Two neighbouring widths compared, the narrower (`a`) to the wider (`b`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LayoutDiff {
    pub verdict: Verdict,
    /// The differences the records show for certain, from `a` to `b`, in a fixed order. They name
    /// no width, so the same change found at another width reads the same.
    pub what: Vec<String>,
    /// Differences something other than layout can also explain.
    pub unclear: Vec<String>,
    /// Why the verdict is `unsure`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unsure: Option<String>,
}

/// The lines a run's boxes are on: boxes whose vertical centres are within half the smaller
/// height of each other share a line.
fn lines(bs: &[TextBox]) -> usize {
    let mut cs: Vec<(f64, f64)> = bs.iter().map(|b| (b[1] + b[3] / 2.0, b[3])).collect();
    cs.sort_by(|p, q| p.0.total_cmp(&q.0));
    let mut n = 0;
    let mut last: Option<(f64, f64)> = None;
    for (c, h) in cs {
        if last.is_none_or(|(lc, lh)| (c - lc).abs() > lh.min(h) / 2.0) {
            n += 1;
            last = Some((c, h));
        }
    }
    n
}

/// The box around a set of boxes.
pub(crate) fn union(bs: &[TextBox]) -> TextBox {
    let (x0, y0, x1, y1) = bs.iter().fold(
        (f64::MAX, f64::MAX, f64::MIN, f64::MIN),
        |(x0, y0, x1, y1), b| {
            (
                x0.min(b[0]),
                y0.min(b[1]),
                x1.max(b[0] + b[2]),
                y1.max(b[1] + b[3]),
            )
        },
    );
    [x0, y0, x1 - x0, y1 - y0]
}

fn plural(n: u64, one: &str) -> String {
    if n == 1 {
        format!("1 {one}")
    } else {
        format!("{n} {one}s")
    }
}

impl Layout {
    /// The layout a record shows at `width` (px; without it, overflow is read from text outside
    /// the frame only).
    pub fn new(r: &Record, width: Option<f64>) -> Self {
        let mut items = BTreeMap::new();
        for e in &r.elements {
            let inner = format!("{}/", e.path);
            let text = r
                .runs
                .iter()
                .find(|run| run.path.starts_with(&inner) && !run.s.trim().is_empty());
            let label = match text {
                Some(run) => format!("{} {}", e.tag, quoted(&run.s)),
                None => e.tag.clone(),
            };
            let it = Item {
                path: e.path.clone(),
                tag: Some(e.tag.clone()),
                s: None,
                label: label.trim().to_string(),
                bx: e.bx,
                lines: 1,
            };
            items.insert(format!("{} {}", e.tag, e.path), it);
        }
        for run in r.runs.iter().filter(|run| !run.boxes.is_empty()) {
            let it = Item {
                path: run.path.clone(),
                tag: None,
                s: Some(run.s.clone()),
                label: run.key.clone().unwrap_or_else(|| quoted(&run.s)),
                bx: union(&run.boxes),
                lines: lines(&run.boxes),
            };
            items.insert(run.path.clone(), it);
        }
        let mut unseen = Vec::new();
        if r.skipped.iframes > 0 {
            unseen.push(format!(
                "{} not recorded",
                plural(r.skipped.iframes, "iframe")
            ));
        }
        if r.skipped.closed_shadow > 0 {
            let n = plural(r.skipped.closed_shadow, "closed shadow root");
            unseen.push(format!("{n} not recorded"));
        }
        Self {
            width,
            items,
            overflow: matches!((r.frame, width), (Some(f), Some(w)) if f.w > w + EDGE_PX),
            off_frame: r.skipped.off_frame > 0,
            unseen,
            truncated: r.truncated,
        }
    }

    /// Parse a record and take its layout at `width`.
    pub fn parse(bytes: &[u8], width: Option<f64>) -> Result<Self, String> {
        Record::parse(bytes).map(|r| Self::new(&r, width))
    }

    /// The fingerprint. Its hash is equal for two widths when their items, arrangement, short-label
    /// wraps and overflow are equal (and, but for a collision of its 64 bits, only then). It is
    /// evidence for a stored breakpoint; [`compare`] decides whether two widths differ.
    pub fn fingerprint(&self) -> Fingerprint {
        let mut canon = String::new();
        for (id, it) in &self.items {
            let _ = writeln!(canon, "i\t{id}\t{}", it.s.as_deref().unwrap_or(""));
        }
        let pairs: Vec<(&Item, &Item)> = self.items.values().map(|it| (it, it)).collect();
        let groups = arrange::arrange(&pairs);
        for (prefix, g) in &groups {
            let _ = writeln!(canon, "a\t{prefix}\t{}", arrange::say(&g.a));
        }
        let wrapped: Vec<&String> = self
            .items
            .iter()
            .filter(|(_, it)| it.short() && it.lines > 1)
            .map(|(id, _)| id)
            .collect();
        for id in &wrapped {
            let _ = writeln!(canon, "w\t{id}");
        }
        let _ = writeln!(canon, "o\t{}\t{}", self.overflow, self.off_frame);
        let digest = Sha256::digest(canon.as_bytes());
        let hash = digest[..8].iter().fold(String::new(), |mut s, b| {
            let _ = write!(s, "{b:02x}");
            s
        });
        Fingerprint {
            hash,
            items: self.items.len(),
            groups: groups.len(),
            wrapped: wrapped.len(),
            overflow: self.overflow,
            off_frame: self.off_frame,
            truncated: self.truncated,
        }
    }

    /// "at 768", or which side when the width is not known.
    fn at(&self, side: &str) -> String {
        match self.width {
            Some(w) => format!("at {w}"),
            None => format!("at the {side} width"),
        }
    }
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

/// The items only `x` has, outermost first, split into those surely shown or hidden and those a
/// colour change can also explain (a painted box with no text of its own that appeared or went).
fn only_in<'a>(x: &'a Layout, y: &Layout) -> (Vec<&'a Item>, Vec<&'a Item>) {
    let only: Vec<&Item> = x
        .items
        .iter()
        .filter(|(id, _)| !y.items.contains_key(*id))
        .map(|(_, it)| it)
        .collect();
    // In the record whatever its colour: a run, or an svg, img, canvas or video.
    let kept: BTreeSet<&str> = only
        .iter()
        .filter(|it| {
            it.tag
                .as_deref()
                .is_none_or(|t| ALWAYS_PAINTED.contains(&t))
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
    let (mut sure, mut unclear) = (Vec::new(), Vec::new());
    for it in &only {
        let p = it.path.as_str();
        if sure_paths.contains(p) {
            if !within(p, &sure_paths) {
                sure.push(*it);
            }
        } else if !within(p, &all) {
            unclear.push(*it);
        }
    }
    (sure, unclear)
}

/// Compare the layouts at two neighbouring widths of one sweep, the narrower first.
pub fn compare(a: &Layout, b: &Layout) -> LayoutDiff {
    let unsure = |why: String| LayoutDiff {
        verdict: Verdict::Unsure,
        what: vec![],
        unclear: vec![],
        unsure: Some(why),
    };
    for (l, side) in [(a, "narrower"), (b, "wider")] {
        if l.truncated {
            return unsure(format!(
                "the record {} is cut at the cap: the rest is not recorded",
                l.at(side)
            ));
        }
        if l.items.is_empty() {
            return unsure(format!("nothing is recorded {}", l.at(side)));
        }
    }
    let (mut what, mut unclear) = (Vec::new(), Vec::new());
    let (hidden, hidden_unclear) = only_in(a, b);
    let (shown, shown_unclear) = only_in(b, a);
    for (word, sure, maybe) in [
        ("hidden", &hidden, &hidden_unclear),
        ("shown", &shown, &shown_unclear),
    ] {
        if !sure.is_empty() {
            let labels: Vec<&str> = sure.iter().map(|it| it.label.as_str()).collect();
            what.push(format!("{word}: {}", listed(&labels)));
        }
        if !maybe.is_empty() {
            let labels: Vec<&str> = maybe.iter().map(|it| it.label.as_str()).collect();
            unclear.push(format!(
                "{word} (or only its paint changed): {}",
                listed(&labels)
            ));
        }
    }
    let common: Vec<(&Item, &Item)> = a
        .items
        .iter()
        .filter_map(|(id, x)| b.items.get(id).map(|y| (x, y)))
        .collect();
    for (x, y) in &common {
        if x.s != y.s {
            let (p, q) = (x.s.as_deref().unwrap_or(""), y.s.as_deref().unwrap_or(""));
            what.push(format!("text: {} → {}", quoted(p), quoted(q)));
        }
    }
    let line = |n: usize| if n > 1 { "2+ lines" } else { "1 line" };
    for (x, y) in &common {
        if x.short() && y.short() && (x.lines > 1) != (y.lines > 1) {
            what.push(format!(
                "wrap: {} {} → {}",
                y.label,
                line(x.lines),
                line(y.lines)
            ));
        }
    }
    for g in arrange::arrange(&common).into_values() {
        if g.a.iter().map(|s| s.rel).eq(g.b.iter().map(|s| s.rel)) {
            continue;
        }
        let clear =
            g.a.iter()
                .zip(&g.b)
                .all(|(p, q)| p.rel == q.rel || (p.clear && q.clear));
        let line = format!(
            "{}: {} → {}",
            g.label,
            arrange::say(&g.a),
            arrange::say(&g.b)
        );
        if clear {
            what.push(line);
        } else {
            unclear.push(format!("{line} (at the edge of a threshold)"));
        }
    }
    let fits = |o: bool, yes: &str| {
        if o {
            yes.to_string()
        } else {
            "fits".to_string()
        }
    };
    if a.overflow != b.overflow {
        let (p, q) = (
            fits(a.overflow, "wider than the frame"),
            fits(b.overflow, "wider than the frame"),
        );
        what.push(format!("overflow: {p} → {q}"));
    }
    if a.off_frame != b.off_frame {
        let (p, q) = (
            fits(a.off_frame, "text outside the frame"),
            fits(b.off_frame, "text outside the frame"),
        );
        what.push(format!("off frame: {p} → {q}"));
    }
    let verdict = if !what.is_empty() {
        Verdict::Different
    } else if !unclear.is_empty() || !a.unseen.is_empty() || !b.unseen.is_empty() {
        Verdict::Unsure
    } else {
        Verdict::Same
    };
    let why = (verdict == Verdict::Unsure).then(|| {
        if let Some(first) = unclear.first() {
            format!("the only differences can also be something other than layout: {first}")
        } else {
            let mut seen: Vec<String> = Vec::new();
            for (l, side) in [(a, "narrower"), (b, "wider")] {
                for u in &l.unseen {
                    seen.push(format!("{u} {}", l.at(side)));
                }
            }
            format!("{}: their layout is not compared", seen.join("; "))
        }
    });
    LayoutDiff {
        verdict,
        what,
        unclear,
        unsure: why,
    }
}

#[cfg(test)]
#[path = "layout_tests.rs"]
mod tests;
