//! Breakpoints: where a sweep found the layout to change, and how a sweep's findings match a
//! story's stored set.
//!
//! A breakpoint is an interval `lo..=hi` of widths (the layout at `lo` differs from the one at
//! `hi`) and `what` changed, as [`super::compare`] says it (no width in it). A found breakpoint
//! matches a stored one when their `what` lists are equal as multisets (order does not count,
//! repeats do) and their intervals are at most
//! `precision` px apart. The rest, in this order:
//! - **moved**: the same `what` further away ("moved 768 → 700"), the nearest first;
//! - **changed**: intervals within `precision`, a different `what`;
//! - **new** (found only) and **gone** (stored only).
//!
//! Ties are broken by the order of the lists, so the same inputs always give the same findings.

use serde::{Deserialize, Serialize};

use super::{compare, Layout, Verdict};

/// One breakpoint, as stored in a story's set and as a sweep finds it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Breakpoint {
    pub lo: u32,
    pub hi: u32,
    pub what: Vec<String>,
    /// The fingerprint hashes at `lo` and `hi` (evidence; never matched on).
    #[serde(default)]
    pub from: String,
    #[serde(default)]
    pub to: String,
}

impl Breakpoint {
    /// The breakpoint between the layouts at `lo` and `hi`, when they surely differ. `unsure` and
    /// `same` give none: the sweep reports an unsure interval itself.
    pub fn between(lo: u32, a: &Layout, hi: u32, b: &Layout) -> Option<Self> {
        let d = compare(a, b);
        (d.verdict == Verdict::Different).then(|| Self {
            lo,
            hi,
            what: d.what,
            from: a.fingerprint().hash,
            to: b.fingerprint().hash,
        })
    }

    /// `what`, sorted: equal for two breakpoints exactly when their lists are equal as multisets.
    fn whats(&self) -> Vec<&str> {
        let mut w: Vec<&str> = self.what.iter().map(String::as_str).collect();
        w.sort_unstable();
        w
    }

    /// How far apart two intervals are, px (0 when they overlap).
    fn gap(&self, o: &Self) -> u32 {
        self.lo.max(o.lo).saturating_sub(self.hi.min(o.hi))
    }
}

/// How one found or stored breakpoint compares with the stored set. Indices are into the lists
/// [`match_breakpoints`] was given.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Finding {
    Matched {
        stored: usize,
        found: usize,
    },
    Moved {
        stored: usize,
        found: usize,
        /// The stored `hi` and the found `hi`: the first width with the new layout.
        from: u32,
        to: u32,
        say: String,
    },
    Changed {
        stored: usize,
        found: usize,
        /// In the found `what`, not the stored one.
        added: Vec<String>,
        /// In the stored `what`, not the found one.
        removed: Vec<String>,
        say: String,
    },
    New {
        found: usize,
        say: String,
    },
    Gone {
        stored: usize,
        say: String,
    },
}

impl Finding {
    /// Anything but a match.
    pub fn is_finding(&self) -> bool {
        !matches!(self, Finding::Matched { .. })
    }
}

/// The lines of sorted `x` not in sorted `y`, each as often as `x` has it more than `y`.
fn minus(x: &[&str], y: &[&str]) -> Vec<String> {
    let mut rest: Vec<&str> = y.to_vec();
    let mut out = Vec::new();
    for w in x {
        match rest.iter().position(|r| r == w) {
            Some(i) => {
                rest.remove(i);
            }
            None => out.push((*w).to_string()),
        }
    }
    out
}

fn span(b: &Breakpoint) -> String {
    if b.lo + 1 >= b.hi {
        format!("{}", b.hi)
    } else {
        format!("{}–{}", b.lo, b.hi)
    }
}

/// Pair each stored and found breakpoint at most once, by `rank` (smallest first, list order on a
/// tie), among the pairs `ok` allows.
fn pair(
    stored: &[Breakpoint],
    found: &[Breakpoint],
    used: &mut (Vec<bool>, Vec<bool>),
    ok: impl Fn(&Breakpoint, &Breakpoint) -> bool,
) -> Vec<(usize, usize)> {
    let mut cands: Vec<(u32, usize, usize)> = Vec::new();
    for (i, s) in stored.iter().enumerate() {
        for (j, f) in found.iter().enumerate() {
            if !used.0[i] && !used.1[j] && ok(s, f) {
                cands.push((s.gap(f), i, j));
            }
        }
    }
    cands.sort_unstable();
    let mut out = Vec::new();
    for (_, i, j) in cands {
        if !used.0[i] && !used.1[j] {
            used.0[i] = true;
            used.1[j] = true;
            out.push((i, j));
        }
    }
    out
}

/// Match a sweep's breakpoints (`found`) against a story's stored set, intervals within
/// `precision` px. One finding per pair or leftover: matches, then moved, changed, new and gone,
/// each in list order.
pub fn match_breakpoints(
    stored: &[Breakpoint],
    found: &[Breakpoint],
    precision: u32,
) -> Vec<Finding> {
    let mut used = (vec![false; stored.len()], vec![false; found.len()]);
    let near = |s: &Breakpoint, f: &Breakpoint| s.gap(f) <= precision;
    let same = |s: &Breakpoint, f: &Breakpoint| s.whats() == f.whats();
    let mut out = Vec::new();
    let mut matched = pair(stored, found, &mut used, |s, f| same(s, f) && near(s, f));
    matched.sort_unstable();
    out.extend(
        matched
            .into_iter()
            .map(|(stored, found)| Finding::Matched { stored, found }),
    );
    let mut moved = pair(stored, found, &mut used, same);
    moved.sort_unstable();
    for (i, j) in moved {
        let (s, f) = (&stored[i], &found[j]);
        out.push(Finding::Moved {
            stored: i,
            found: j,
            from: s.hi,
            to: f.hi,
            say: format!("{} moved {} → {}", s.what.join("; "), span(s), span(f)),
        });
    }
    let mut changed = pair(stored, found, &mut used, near);
    changed.sort_unstable();
    for (i, j) in changed {
        let (s, f) = (&stored[i], &found[j]);
        let (sw, fw) = (s.whats(), f.whats());
        let (added, removed) = (minus(&fw, &sw), minus(&sw, &fw));
        let say = format!(
            "at {}: {} → {}",
            span(f),
            s.what.join("; "),
            f.what.join("; ")
        );
        out.push(Finding::Changed {
            stored: i,
            found: j,
            added,
            removed,
            say,
        });
    }
    for (j, f) in found.iter().enumerate().filter(|(j, _)| !used.1[*j]) {
        out.push(Finding::New {
            found: j,
            say: format!("new at {}: {}", span(f), f.what.join("; ")),
        });
    }
    for (i, s) in stored.iter().enumerate().filter(|(i, _)| !used.0[*i]) {
        out.push(Finding::Gone {
            stored: i,
            say: format!("gone from {}: {}", span(s), s.what.join("; ")),
        });
    }
    out
}

#[cfg(test)]
#[path = "breakpoints_tests.rs"]
mod tests;
