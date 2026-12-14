//! Step 6: a group's members compared, and the verdict: `same`, `different` (with the member to
//! open on) or `unsure` (with the reason), each with its evidence. Members are a story's widths
//! today; they are labelled, so a story's themes or states can be members later.
//!
//! - Every member that has to be described must be: one that cannot is `unsure`.
//! - (a) A member that passed while others changed makes the verdict `different`, from the gate's
//!   own results.
//! - The confidence: `high` when every changed member has both text records, none is truncated, all
//!   share one known environment, at most [`HIGH_UNATTRIBUTED`] of each one's changed pixels are
//!   outside every recorded element, and its listed colour swaps cover at least [`MIN_COVERAGE`] of
//!   its flat changed pixels (or it is a shape change with geometry to show for it). `medium` when
//!   exactly one of those fails and no member has more than [`MEDIUM_UNATTRIBUTED`] unattributed.
//!   Otherwise the verdict is `unsure`, with the reasons.
//! - Every element that changed at a member must be matched unambiguously at every other changed
//!   member (`agree::matching`: by key or name, one candidate, a consistent box), or be one whose
//!   tag that member does not draw at all ("not here"). Otherwise the verdict is `unsure`, naming
//!   the element and why, whatever the comparison would say.
//! - (b) to (f) (`agree`): the changed members are grouped, each joining the first group whose
//!   every member it agrees with. One group is `same`. Otherwise `different`: a group larger than
//!   every other is the majority, and the first member outside it in the group's order is the one
//!   to open on; on a tie, or with only two changed members, the first changed member.
//!
//! It informs and never decides: no approval, gate or exit code reads it. Its work is a few
//! comparisons per pair of members, on descriptions that are already bounded.

use serde::ser::SerializeMap;
use serde::{Serialize, Serializer};

use super::agree::{self, class, significant, Differ, Match};
use super::say::{self, join};
use super::{Description, Geometry, Kind, Reflow, TextChange};

/// The most unattributed share of a member's changed pixels for a `high` confidence.
pub const HIGH_UNATTRIBUTED: f64 = 0.10;
/// The most for a `medium` one.
pub const MEDIUM_UNATTRIBUTED: f64 = 0.30;
/// The least share of the flat changed pixels the listed colour swaps cover, for a colour change.
pub const MIN_COVERAGE: f64 = 0.9;
/// The most elements a member lists.
const MAX_ELEMENTS: usize = 8;

/// A member's state in the check, and its description when it changed.
#[derive(Debug, Clone)]
pub enum State {
    Changed(Box<Description>),
    /// It passed.
    Unchanged,
    /// It could not be described, and why (no baseline image, no render).
    Missing(String),
}

/// One member of a group.
#[derive(Debug, Clone)]
pub struct GroupMember {
    /// Its label: the width for a width group (`"390"`).
    pub label: String,
    pub state: State,
    /// The environment it was rendered in, when the render's and the baseline's are known and the
    /// same.
    pub env: Option<String>,
    /// Why its text records are missing, when the caller knows.
    pub note: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Call {
    Same,
    Different,
    Unsure,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Confidence {
    High,
    Medium,
    Low,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SwapOut {
    pub from: String,
    pub to: String,
    pub share: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ElementOut {
    pub label: String,
    /// `same`, `moved`, `resized`, `added` or `removed`.
    pub geometry: &'static str,
    pub px: usize,
}

/// What every member's change has in common (a `same` verdict).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Common {
    pub kind: Kind,
    pub colours: Vec<SwapOut>,
    pub elements: Vec<ElementOut>,
    pub text: Vec<TextChange>,
}

/// One member's evidence.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberOut {
    /// `changed`, `unchanged` or `missing`.
    pub state: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<Kind>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub colours: Vec<SwapOut>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub elements: Vec<ElementOut>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub text: Vec<TextChange>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub reflow: Vec<Reflow>,
    /// The share of its changed pixels outside every recorded element.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unattributed: Option<f64>,
    /// Elements that changed at another member and that this one does not draw (neutral).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub not_here: Vec<String>,
    /// How it differs from the majority (or from the first changed member's group).
    pub differs: Vec<Differ>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub say: Option<String>,
}

/// The members in the group's order, as a JSON object keyed by label.
#[derive(Debug, Clone, PartialEq)]
pub struct Members(pub Vec<(String, MemberOut)>);

impl Serialize for Members {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut m = s.serialize_map(Some(self.0.len()))?;
        for (k, v) in &self.0 {
            m.serialize_entry(k, v)?;
        }
        m.end()
    }
}

/// The verdict on a group (format version 1).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Verdict {
    pub v: u32,
    pub verdict: Call,
    pub confidence: Confidence,
    /// The member to open on (a `different` verdict).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub open_on: Option<String>,
    pub say: String,
    pub common: Option<Common>,
    pub members: Members,
    /// Why it is unsure.
    pub unsure: Option<String>,
}

fn share(px: usize, of: usize) -> f64 {
    super::r3(px as f64 / of.max(1) as f64)
}

fn swaps(d: &Description) -> Vec<SwapOut> {
    let s = |x: &super::Swap| SwapOut {
        from: x.from.clone(),
        to: x.to.clone(),
        share: x.share,
    };
    d.colours.iter().map(s).collect()
}

fn elements(d: &Description) -> Vec<ElementOut> {
    let e = |e: &super::ElementChange| ElementOut {
        label: e.label.clone(),
        geometry: class(e.geometry),
        px: e.px,
    };
    significant(d).take(MAX_ELEMENTS).map(e).collect()
}

fn member_out(m: &GroupMember) -> MemberOut {
    let blank = |state| MemberOut {
        state,
        kind: None,
        colours: vec![],
        elements: vec![],
        text: vec![],
        reflow: vec![],
        unattributed: None,
        not_here: vec![],
        differs: vec![],
        say: None,
    };
    match &m.state {
        State::Unchanged => blank("unchanged"),
        State::Missing(why) => MemberOut {
            say: Some(why.clone()),
            ..blank("missing")
        },
        State::Changed(d) => MemberOut {
            kind: Some(d.kind),
            colours: swaps(d),
            elements: elements(d),
            text: d
                .text
                .as_ref()
                .map(|t| t.changes.clone())
                .unwrap_or_default(),
            reflow: d
                .text
                .as_ref()
                .map(|t| t.reflow.clone())
                .unwrap_or_default(),
            unattributed: Some(share(d.unattributed_px, d.changed_px)),
            ..blank("changed")
        },
    }
}

/// Percent, whole.
fn pct(v: f64) -> String {
    format!("{}%", (v * 100.0).round())
}

/// The confidence checks that fail, each with its reason, and the largest unattributed share.
fn misses(changed: &[(&GroupMember, &Description)]) -> (Vec<String>, f64) {
    let labels = |f: &dyn Fn(&GroupMember, &Description) -> bool| -> Vec<&str> {
        changed
            .iter()
            .filter(|(m, d)| f(m, d))
            .map(|(m, _)| m.label.as_str())
            .collect()
    };
    let mut out = Vec::new();
    let no_rec = labels(&|_, d| !(d.records.base && d.records.cur));
    if !no_rec.is_empty() {
        let notes: Vec<_> = changed
            .iter()
            .filter(|(m, _)| no_rec.contains(&m.label.as_str()))
            .map(|(m, _)| m.note.as_deref())
            .collect();
        let note = notes[0].filter(|n| notes.iter().all(|x| x == &Some(*n)));
        out.push(match note {
            Some(n) => format!("no text record at {}: {n}", join(&no_rec)),
            None => format!("no text record at {}", join(&no_rec)),
        });
    }
    let cut = labels(&|_, d| d.records.truncated || d.text.as_ref().is_some_and(|t| t.truncated));
    if !cut.is_empty() {
        out.push(format!("text records truncated at {}", join(&cut)));
    }
    let unknown = labels(&|m, _| m.env.is_none());
    let first_env = changed.first().and_then(|(m, _)| m.env.as_ref());
    if !unknown.is_empty() {
        out.push(format!("environment unknown at {}", join(&unknown)));
    } else if changed.iter().any(|(m, _)| m.env.as_ref() != first_env) {
        out.push("members rendered in different environments".into());
    }
    let un = |d: &Description| d.unattributed_px as f64 / d.changed_px.max(1) as f64;
    // The first of the largest, in the group's order.
    let worst = changed
        .iter()
        .filter(|(_, d)| d.records.base && d.records.cur)
        .rev()
        .max_by(|p, q| un(p.1).total_cmp(&un(q.1)));
    if let Some((m, d)) = worst.filter(|(_, d)| un(d) > HIGH_UNATTRIBUTED) {
        out.push(format!(
            "{} of the changed pixels at {} are outside any recorded element",
            pct(un(d)),
            m.label
        ));
    }
    let geometric = |d: &Description| {
        d.size_changed.is_some() || d.elements.iter().any(|e| e.geometry != Geometry::Same)
    };
    let thin = changed
        .iter()
        .filter(|(_, d)| {
            d.colour_coverage < MIN_COVERAGE && !(d.kind == Kind::Shape && geometric(d))
        })
        .min_by(|p, q| p.1.colour_coverage.total_cmp(&q.1.colour_coverage));
    if let Some((m, d)) = thin {
        out.push(format!(
            "only {} of the flat changed pixels at {} are in the listed colour swaps",
            pct(d.colour_coverage),
            m.label
        ));
    }
    let max_un = changed.iter().map(|(_, d)| un(d)).fold(0.0, f64::max);
    (out, max_un)
}

/// The changed members in groups that agree, each a list of indices into `changed`.
fn groups(changed: &[(&GroupMember, &Description)]) -> Vec<Vec<usize>> {
    let mut gs: Vec<Vec<usize>> = Vec::new();
    for (i, (_, d)) in changed.iter().enumerate() {
        // Agreement is not transitive (an element one member does not draw is neutral), so a
        // member joins a group only if it agrees with every member already in it, both ways.
        let agrees = |j: usize| {
            agree::differ(changed[j].1, d).is_empty() && agree::differ(d, changed[j].1).is_empty()
        };
        match gs.iter_mut().find(|g| g.iter().all(|&j| agrees(j))) {
            Some(g) => g.push(i),
            None => gs.push(vec![i]),
        }
    }
    gs
}

/// Compare a group's members, in the group's order (for widths, the configured order).
pub fn verdict(members: &[GroupMember]) -> Verdict {
    let mut outs: Vec<MemberOut> = members.iter().map(member_out).collect();
    let changed: Vec<(&GroupMember, &Description)> = members
        .iter()
        .filter_map(|m| match &m.state {
            State::Changed(d) => Some((m, d.as_ref())),
            _ => None,
        })
        .collect();
    let idx = |m: &GroupMember| members.iter().position(|x| std::ptr::eq(x, m)).unwrap_or(0);
    // Elements that changed somewhere and that a changed member draws nothing like (`notHere`),
    // or that it cannot be matched at: (element, why, the members involved).
    let mut unmatched: Vec<(String, &str, Vec<usize>)> = Vec::new();
    for (m, d) in &changed {
        let mut not_here: Vec<String> = Vec::new();
        for (o, od) in changed.iter().filter(|(o, _)| !std::ptr::eq(*o, *m)) {
            for e in significant(od) {
                match agree::matching(d, e, od.width) {
                    Match::NotHere if !not_here.contains(&e.label) => {
                        not_here.push(e.label.clone());
                    }
                    Match::Unmatched(why) => {
                        let at = [idx(o), idx(m)];
                        match unmatched.iter_mut().find(|u| u.0 == e.label && u.1 == why) {
                            Some(u) => {
                                for i in at {
                                    if !u.2.contains(&i) {
                                        u.2.push(i);
                                    }
                                }
                            }
                            None => unmatched.push((e.label.clone(), why, at.to_vec())),
                        }
                    }
                    _ => {}
                }
            }
        }
        outs[idx(m)].not_here = not_here;
    }
    let unmatched: Vec<String> = unmatched
        .iter()
        .map(|(e, why, at)| {
            let mut at = at.clone();
            at.sort_unstable();
            let at: Vec<&str> = at.iter().map(|&i| members[i].label.as_str()).collect();
            format!(
                "{e} is not matched unambiguously across {} ({why})",
                join(&at)
            )
        })
        .collect();
    let out = |call, confidence, open_on, say: String, unsure, outs| Verdict {
        v: 1,
        verdict: call,
        confidence,
        open_on,
        say,
        common: None,
        members: Members(members.iter().map(|m| m.label.clone()).zip(outs).collect()),
        unsure,
    };
    let missing: Vec<String> = members
        .iter()
        .filter_map(|m| match &m.state {
            State::Missing(why) => Some(format!("nothing to compare at {}: {why}", m.label)),
            _ => None,
        })
        .collect();
    if !missing.is_empty() {
        let why = missing.join("; ");
        return out(
            Call::Unsure,
            Confidence::Low,
            None,
            format!("Unsure: {why}"),
            Some(why),
            outs,
        );
    }
    let all: Vec<&str> = members.iter().map(|m| m.label.as_str()).collect();
    if changed.is_empty() {
        let say = format!("Unchanged at {}", join(&all));
        return out(Call::Same, Confidence::High, None, say, None, outs);
    }
    let gs = groups(&changed);
    let largest = gs.iter().map(Vec::len).max().unwrap_or(0);
    let majority = gs.iter().filter(|g| g.len() == largest).count() == 1 && changed.len() > 2;
    let reference = if majority {
        gs.iter().position(|g| g.len() == largest).unwrap_or(0)
    } else {
        0
    };
    let rep = changed[gs[reference][0]].1;
    let mut odd: Vec<usize> = Vec::new();
    for list in gs
        .iter()
        .enumerate()
        .filter(|&(g, _)| g != reference)
        .map(|(_, l)| l)
    {
        for &i in list {
            let (m, d) = changed[i];
            // Against every member of the reference group: it may agree with some of them.
            let mut ds: Vec<(Differ, String)> = Vec::new();
            for &j in &gs[reference] {
                for (k, p) in agree::differ(changed[j].1, d) {
                    if !ds.iter().any(|(x, _)| *x == k) {
                        ds.push((k, p));
                    }
                }
            }
            ds.sort_by_key(|(k, _)| *k);
            let o = &mut outs[idx(m)];
            o.differs = ds.iter().map(|(k, _)| *k).collect();
            o.say = Some(
                ds.iter()
                    .map(|(_, p)| p.as_str())
                    .collect::<Vec<_>>()
                    .join("; "),
            );
            odd.push(i);
        }
    }
    odd.sort_unstable();
    let unchanged: Vec<&str> = members
        .iter()
        .filter(|m| matches!(m.state, State::Unchanged))
        .map(|m| m.label.as_str())
        .collect();
    let first_changed = changed[0].0.label.clone();
    if !unchanged.is_empty() {
        for (m, o) in members.iter().zip(outs.iter_mut()) {
            if matches!(m.state, State::Unchanged) {
                o.differs = vec![Differ::Unchanged];
                o.say = Some("unchanged".into());
            }
        }
        let c: Vec<&str> = changed.iter().map(|(m, _)| m.label.as_str()).collect();
        let say = format!(
            "Changed at {} only; {} unchanged",
            join(&c),
            join(&unchanged)
        );
        return out(
            Call::Different,
            Confidence::High,
            Some(first_changed),
            say,
            None,
            outs,
        );
    }
    let (mut miss, max_un) = misses(&changed);
    // An element that cannot be matched unambiguously: the comparison cannot be trusted either
    // way, so the verdict is unsure.
    let blind = !unmatched.is_empty();
    miss.splice(0..0, unmatched);
    if blind || miss.len() > 1 || (miss.len() == 1 && max_un > MEDIUM_UNATTRIBUTED) {
        let why = miss.join("; ");
        return out(
            Call::Unsure,
            Confidence::Low,
            None,
            format!("Unsure: {why}"),
            Some(why),
            outs,
        );
    }
    let confidence = if miss.is_empty() {
        Confidence::High
    } else {
        Confidence::Medium
    };
    if gs.len() == 1 {
        let say = match all.len() {
            1 => format!("Changed at {}: {}", all[0], say::summary(rep)),
            _ => format!("Same change at {}: {}", join(&all), say::summary(rep)),
        };
        let mut v = out(Call::Same, confidence, None, say, None, outs);
        v.common = Some(Common {
            kind: rep.kind,
            colours: swaps(rep),
            elements: elements(rep),
            text: rep
                .text
                .as_ref()
                .map(|t| t.changes.clone())
                .unwrap_or_default(),
        });
        return v;
    }
    let open_on = if majority {
        changed[odd[0]].0.label.clone()
    } else {
        first_changed
    };
    let labels: Vec<&str> = odd.iter().map(|&i| changed[i].0.label.as_str()).collect();
    let first_say = outs[idx(changed[odd[0]].0)].say.clone().unwrap_or_default();
    let say = format!("Different at {}: {first_say}", join(&labels));
    out(Call::Different, confidence, Some(open_on), say, None, outs)
}

#[cfg(test)]
#[path = "matching_tests.rs"]
mod matching_tests;
#[cfg(test)]
#[path = "verdict_tests.rs"]
mod tests;
