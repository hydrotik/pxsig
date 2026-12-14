//! Text and reflow: the text side of one member's change, split into what does not depend on the
//! width (the copy, restyle, added and removed changes, as a multiset) and what does (reflow).
//!
//! [`crate::text::classify`] labels the change. Moved and pushed runs are left out, since where a
//! run sits depends on the width. A `rewrapped` run whose line count changed is reflow, recorded
//! with its line counts (a run's line boxes); one rewrapped within the same number of lines is a
//! position change and is left out too.

use serde::Serialize;

use crate::text::{self, ChangeKind, Pixels, Record, Run, Tolerances};

/// One width-independent text change: its kind, the strings and the font facts that differ.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct TextChange {
    pub kind: ChangeKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub was: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub now: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub s: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub facts: Vec<&'static str>,
}

/// A run that wraps onto another number of lines.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reflow {
    pub s: String,
    pub lines_before: usize,
    pub lines_after: usize,
}

/// The text side of one member's change.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Words {
    /// The width-independent changes, sorted (a multiset).
    pub changes: Vec<TextChange>,
    pub reflow: Vec<Reflow>,
    /// The classification listed only part of its changes, or a record hit the capture's cap.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub truncated: bool,
}

/// A run's line count: its line boxes. The run is found by path and string, else by string.
fn lines(r: &Record, path: &str, s: &str) -> Option<usize> {
    let by = |f: &dyn Fn(&Run) -> bool| r.runs.iter().find(|run| f(run));
    by(&|run| run.path == path && run.s == s)
        .or_else(|| by(&|run| run.s == s))
        .map(|run| run.boxes.len())
}

/// The text side of a member's change, from both records and the changed pixels.
pub(crate) fn words(a: &Record, b: &Record, px: Pixels<'_>, t: &Tolerances) -> Words {
    let c = text::classify(a, b, px, t);
    let mut changes = Vec::new();
    let mut reflow = Vec::new();
    for ch in &c.changes {
        match ch.kind {
            ChangeKind::Moved => {}
            ChangeKind::Rewrapped => {
                let s = ch.s.clone().unwrap_or_default();
                let before = lines(a, &ch.path, &s);
                let after = lines(b, &ch.path, &s);
                if let (Some(lb), Some(la)) = (before, after) {
                    if lb != la {
                        reflow.push(Reflow {
                            s,
                            lines_before: lb,
                            lines_after: la,
                        });
                    }
                }
            }
            kind => changes.push(TextChange {
                kind,
                was: ch.was.clone(),
                now: ch.now.clone(),
                s: ch.s.clone(),
                facts: ch.facts.clone(),
            }),
        }
    }
    changes.sort();
    Words {
        changes,
        reflow,
        truncated: c.truncated || c.change_count > c.changes.len(),
    }
}
