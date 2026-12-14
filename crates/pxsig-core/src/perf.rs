//! The performance signature's statistics (design §3.9): pure and deterministic, no IO.
//!
//! - **Counts** (commits, rendered components, `cls` to 0.01) are exact: any difference from the
//!   anchor is a change ([`counts`]).
//! - **Timings** are judged against a nominal range: the approved anchor's centre plus a spread
//!   learned from the samples since the anchor (MAD × 1.4826 over the last 30), never below half
//!   the anchor's snapshot spread or the absolute floor ([`evaluate`]).
//! - Timings are compared after [`normalise`] scales them by the session's calibration workload.
//! - A metric is Learning (k = 5, never fails) or Hardened (k = 3) ([`harden`]).
//!
//! Gate levels, the sample store and the anchors file are the caller's (`packages/pxsig`).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

pub mod harden;
pub mod stats;

pub use harden::{Hardening, Reset, Rule, Sample, State};
use stats::{check_samples, hodges_lehmann, mann_whitney, median, robust_spread, RankTest};

/// The learned spread uses at most this many of the latest samples; so does the rank test's
/// baseline window.
pub const WINDOW: usize = 30;
/// This check needs at least this many samples for the rank test (the capture plus
/// `perf.samples` ≥ 3); with fewer, a sample outside the range is the test.
pub const MIN_RANK_SAMPLES: usize = 4;
/// p below this, with the effect over the floor: likely.
pub const P_LIKELY: f64 = 0.01;
/// p below this: possible.
pub const P_POSSIBLE: f64 = 0.05;
/// Outside the range in at least this many of the last [`RECENT_CHECKS`] checks (this one
/// included): likely.
pub const RECENT_LIKELY: usize = 3;
pub const RECENT_CHECKS: usize = 5;

/// The range's half-width in spreads.
pub fn k_of(state: State) -> f64 {
    match state {
        State::Learning => 5.0,
        State::Hardened => 3.0,
    }
}

/// A timing scaled to the anchor's machine: `raw × calib_ref / calib`. `calib` is this session's
/// calibration workload (ms), `calib_ref` the one recorded with the anchor.
pub fn normalise(raw: f64, calib: f64, calib_ref: f64) -> Result<f64, String> {
    check_samples(&[raw], "raw")?;
    for (v, what) in [(calib, "calib"), (calib_ref, "calibRef")] {
        if !(v.is_finite() && v > 0.0) {
            return Err(format!("{what} must be a finite number over 0"));
        }
    }
    Ok(raw * calib_ref / calib)
}

/// The calibration bucket of the environment key: `round(log2(calib))`.
pub fn calib_bucket(calib: f64) -> Result<i32, String> {
    if !(calib.is_finite() && calib > 0.0) {
        return Err("calib must be a finite number over 0".into());
    }
    Ok(calib.log2().round() as i32)
}

/// The concurrency class of the environment key, from the pages rendering at once.
pub fn concurrency_class(pages: u32) -> &'static str {
    match pages {
        0..=1 => "1",
        2..=4 => "2-4",
        _ => "5+",
    }
}

/// One count metric that differs from the anchor (`None`: absent on that side).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CountChange {
    pub metric: String,
    pub before: Option<f64>,
    pub after: Option<f64>,
}

/// Count metrics against the anchor's, exact to 0.01 (counts are whole; `cls` is not).
pub fn counts(
    anchor: &BTreeMap<String, f64>,
    current: &BTreeMap<String, f64>,
) -> Result<Vec<CountChange>, String> {
    for (side, m) in [("anchor", anchor), ("current", current)] {
        for (k, v) in m {
            if !v.is_finite() {
                return Err(format!("{side}.{k} is not a finite number"));
            }
        }
    }
    let hundredths = |v: f64| (v * 100.0).round();
    let mut keys: Vec<&String> = anchor.keys().chain(current.keys()).collect();
    keys.sort();
    keys.dedup();
    Ok(keys
        .into_iter()
        .filter_map(|k| {
            let (b, a) = (anchor.get(k).copied(), current.get(k).copied());
            let same = matches!((b, a), (Some(x), Some(y)) if hundredths(x) == hundredths(y));
            (!same).then(|| CountChange {
                metric: k.clone(),
                before: b,
                after: a,
            })
        })
        .collect())
}

/// The anchor a person approved (from `<store>/perf.json`): the centre, and the spread at the
/// time, kept so a store with no history still has a range.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Anchor {
    pub centre: f64,
    pub spread: f64,
}

/// The effect-size floor: a change must be at least this large, relative and absolute, to be
/// flagged (`perf.floor`). `spread` is the absolute floor of the spread; by default `ms / k`, so
/// a range is never narrower than ± `ms`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Floors {
    pub relative: f64,
    pub ms: f64,
    pub spread: Option<f64>,
}

impl Default for Floors {
    fn default() -> Self {
        Self {
            relative: 0.2,
            ms: 2.0,
            spread: None,
        }
    }
}

/// One timing metric of one entry in one environment key, at one check.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimingInput {
    pub metric: String,
    /// This check's id, counted with the samples' to tell distinct checks apart.
    #[serde(default)]
    pub check: String,
    #[serde(default)]
    pub anchor: Option<Anchor>,
    /// Every sample since the anchor (all of them with no anchor), oldest first, normalised; not
    /// this check's.
    #[serde(default)]
    pub samples: Vec<Sample>,
    /// This check's samples, normalised (or raw with `calib`).
    pub current: Vec<f64>,
    /// `{ now, ref }`: `current` is raw and is normalised by this session's calibration.
    #[serde(default)]
    pub calib: Option<Calib>,
    /// The values of the previous checks (each check's median), oldest first; the last four are
    /// read.
    #[serde(default)]
    pub recent: Vec<f64>,
    /// The state stored after the previous check.
    #[serde(default)]
    pub prev: Hardening,
    #[serde(default)]
    pub reset: Option<Reset>,
    #[serde(default)]
    pub floor: Floors,
    #[serde(default)]
    pub hardening: Rule,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Calib {
    pub now: f64,
    #[serde(rename = "ref")]
    pub reference: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Verdict {
    Ok,
    Possible,
    Likely,
    /// Information: faster than the range, by more than the floor.
    Faster,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Range {
    pub centre: f64,
    pub spread: f64,
    pub k: f64,
    pub low: f64,
    pub high: f64,
}

/// How many of the recent checks (this one last) were above or below the range.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Outside {
    pub above: usize,
    pub below: usize,
    pub of: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimingVerdict {
    pub metric: String,
    /// The state this check was judged in.
    pub state: State,
    /// The state to store for the next check (this check's samples counted).
    pub next: Hardening,
    pub verdict: Verdict,
    /// `"range"` (a value outside the range) or `"rank"` (the Mann–Whitney U test).
    pub test: &'static str,
    /// This check's value: the median of its normalised samples.
    pub value: f64,
    /// This check's normalised samples.
    pub current: Vec<f64>,
    pub range: Option<Range>,
    /// The shift from the centre: `value − centre`, or the Hodges–Lehmann shift for `rank`.
    pub shift: Option<f64>,
    /// `shift / centre`; infinite (`null` in JSON) for a shift from a centre of 0.
    pub relative: Option<f64>,
    pub p_greater: Option<f64>,
    pub p_less: Option<f64>,
    pub outside: Outside,
    pub say: String,
}

fn validate(t: &TimingInput) -> Result<Vec<f64>, String> {
    if t.current.is_empty() {
        return Err(format!("{}: no samples in this check", t.metric));
    }
    check_samples(&t.current, "current")?;
    let current = match t.calib {
        Some(c) => t
            .current
            .iter()
            .map(|&v| normalise(v, c.now, c.reference))
            .collect::<Result<Vec<_>, _>>()?,
        None => t.current.clone(),
    };
    let hist: Vec<f64> = t.samples.iter().map(|s| s.v).collect();
    check_samples(&hist, "samples")?;
    check_samples(&t.recent, "recent")?;
    if let Some(a) = t.anchor {
        check_samples(&[a.centre, a.spread], "anchor")?;
    }
    let f = t.floor;
    check_samples(&[f.relative, f.ms, f.spread.unwrap_or(0.0)], "floor")?;
    t.hardening.validate()?;
    Ok(current)
}

/// Judge one timing metric at one check.
pub fn evaluate(t: &TimingInput) -> Result<TimingVerdict, String> {
    let current = validate(t)?;
    let prev = if t.reset.is_some() {
        Hardening::default()
    } else {
        t.prev
    };
    let state = if t.anchor.is_some() {
        prev.state
    } else {
        State::Learning
    };
    let mut all = t.samples.clone();
    all.extend(current.iter().map(|&v| Sample {
        v,
        check: t.check.clone(),
    }));
    let next = harden::next(prev, t.anchor.is_some(), &all, &t.hardening);

    let value = median(&current).ok_or("no value")?;
    let hist: Vec<f64> = t.samples.iter().map(|s| s.v).collect();
    let window = &hist[hist.len().saturating_sub(WINDOW)..];
    let centre = match t.anchor {
        Some(a) => Some(a.centre),
        None => median(window),
    };
    let k = k_of(state);
    let range = centre.map(|centre| {
        let learned = (window.len() >= 2).then(|| robust_spread(window)).flatten();
        let snapshot = t.anchor.map(|a| a.spread);
        let spread = learned
            .or(snapshot)
            .unwrap_or(0.0)
            .max(snapshot.map_or(0.0, |s| s * 0.5))
            .max(t.floor.spread.unwrap_or(t.floor.ms / k));
        Range {
            centre,
            spread,
            k,
            low: (centre - k * spread).max(0.0),
            high: centre + k * spread,
        }
    });

    let rank: Option<RankTest> = (current.len() >= MIN_RANK_SAMPLES && window.len() >= 3)
        .then(|| mann_whitney(window, &current))
        .flatten();
    let shift = match (rank, range) {
        (Some(_), _) => hodges_lehmann(window, &current),
        (None, Some(r)) => Some(value - r.centre),
        _ => None,
    };
    let relative = match (shift, range) {
        (Some(s), Some(r)) if r.centre > 0.0 => Some(s / r.centre),
        (Some(s), Some(_)) if s != 0.0 => Some(s.signum() * f64::INFINITY),
        (Some(_), Some(_)) => Some(0.0),
        _ => None,
    };
    let over_floor = match (shift, relative) {
        (Some(s), Some(r)) => s.abs() >= t.floor.ms && r.abs() >= t.floor.relative,
        _ => false,
    };

    let recent = &t.recent[t.recent.len().saturating_sub(RECENT_CHECKS - 1)..];
    let outside = match range {
        Some(r) => {
            let vals = recent.iter().chain(std::iter::once(&value));
            Outside {
                above: vals.clone().filter(|&&v| v > r.high).count(),
                below: vals.filter(|&&v| v < r.low).count(),
                of: recent.len() + 1,
            }
        }
        None => Outside {
            above: 0,
            below: 0,
            of: 0,
        },
    };
    let (above, below) = match range {
        Some(r) => (value > r.high, value < r.low),
        None => (false, false),
    };
    let slower = over_floor && shift.is_some_and(|s| s > 0.0);
    let quicker = over_floor && shift.is_some_and(|s| s < 0.0);
    let verdict = match rank {
        _ if slower && above && outside.above >= RECENT_LIKELY => Verdict::Likely,
        Some(r) if slower && r.p_greater < P_LIKELY => Verdict::Likely,
        Some(r) if slower && (r.p_greater < P_POSSIBLE || above) => Verdict::Possible,
        None if slower && above => Verdict::Possible,
        Some(r) if quicker && (r.p_less < P_LIKELY || below) => Verdict::Faster,
        None if quicker && below => Verdict::Faster,
        _ => Verdict::Ok,
    };
    let evidence = Evidence {
        rank,
        outside,
        counts: (current.len(), window.len()),
    };
    let say = say(&t.metric, verdict, value, range, shift, relative, &evidence);
    Ok(TimingVerdict {
        metric: t.metric.clone(),
        state,
        next,
        verdict,
        test: if rank.is_some() { "rank" } else { "range" },
        value,
        current,
        range,
        shift,
        relative,
        p_greater: rank.map(|r| r.p_greater),
        p_less: rank.map(|r| r.p_less),
        outside,
        say,
    })
}

/// What a sentence cites: the rank test, the recent checks, and (this check's, the window's)
/// sample counts.
struct Evidence {
    rank: Option<RankTest>,
    outside: Outside,
    counts: (usize, usize),
}

fn say(
    metric: &str,
    verdict: Verdict,
    value: f64,
    range: Option<Range>,
    shift: Option<f64>,
    relative: Option<f64>,
    e: &Evidence,
) -> String {
    let Some(r) = range else {
        return format!("ok: {metric} {value:.1} ms, no range yet");
    };
    let label = match verdict {
        Verdict::Ok => {
            return format!(
                "ok: {metric} {value:.1} ms, range {:.1}–{:.1} ms",
                r.low, r.high
            )
        }
        Verdict::Possible => "possible regression",
        Verdict::Likely => "likely regression",
        Verdict::Faster => "faster",
    };
    let s = shift.unwrap_or(0.0);
    let change = match relative {
        Some(rel) if rel.is_finite() => format!("{:+.0}%", rel * 100.0),
        _ => format!("{s:+.1} ms"),
    };
    let mut out = format!(
        "{label}: {metric} {change} ({:.1} → {:.1} ms)",
        r.centre,
        r.centre + s
    );
    if let Some(t) = e.rank {
        let p = if verdict == Verdict::Faster {
            t.p_less
        } else {
            t.p_greater
        };
        let (now, window) = e.counts;
        out += &format!(", p = {p:.3} ({now} samples against {window})");
    }
    let n = if verdict == Verdict::Faster {
        e.outside.below
    } else {
        e.outside.above
    };
    if n > 0 {
        out += &format!(", outside range in {n} of {} runs", e.outside.of);
    }
    out
}

#[cfg(test)]
#[path = "perf/verdict_tests.rs"]
mod tests;
