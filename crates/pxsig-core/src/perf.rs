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
/// The rank test also needs at least this many window samples; the learned spread needs 2 (with
/// fewer, the anchor's snapshot spread is used).
pub const MIN_RANK_WINDOW: usize = 3;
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

/// Count metrics against the anchor's, exact to 0.01: every value is rounded to hundredths
/// before comparing (whole counts are unaffected; `cls` is compared to two decimals).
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
/// a range is never narrower than ± `ms`. The defaults suit React `ms.*`; the caller passes the
/// design's 20 ms for `tbt`, `loafMax` and `inp`.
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
    /// Every sample since the anchor or the last reset, whichever is later (all of them with no
    /// anchor), oldest first, normalised; not this check's. Ignored when `reset` is set.
    #[serde(default)]
    pub samples: Vec<Sample>,
    /// This check's samples, normalised (or raw with `calib`).
    pub current: Vec<f64>,
    /// `{ now, ref }`: `current` is raw and is normalised by this session's calibration.
    #[serde(default)]
    pub calib: Option<Calib>,
    /// The values of the previous checks (each check's median, normalised), oldest first; the
    /// last four are read, against this check's range.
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
    /// The shift from the centre (the anchor's): `value − centre`.
    pub shift: Option<f64>,
    /// `shift / centre`; infinite (`null` in JSON) for a shift from a centre of 0.
    pub relative: Option<f64>,
    /// `rank` only: the Hodges–Lehmann shift of this check's samples over the window.
    pub hodges_lehmann: Option<f64>,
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

/// `shift / base`; a shift from a base of 0 is infinitely large (0 when there is no shift).
fn relative_to(shift: f64, base: f64) -> f64 {
    if base > 0.0 {
        shift / base
    } else if shift != 0.0 {
        shift.signum() * f64::INFINITY
    } else {
        0.0
    }
}

/// Judge one timing metric at one check.
///
/// The range rules (this check outside the range; 3 of the last 5 checks outside it) are always
/// judged against the centre (the approved anchor's, P4), in both modes. The rank test only adds
/// evidence: a significant Hodges–Lehmann shift over the window can raise a verdict in its own
/// direction against the centre (slower needs this check over the effect-size floor above the
/// centre, faster over the floor below it), and never lowers or flips one the range gives: it
/// never flags a change the floor against the centre would not.
///
/// After a `reset`, the samples passed are not counted (they come from before the reset): the
/// range falls back to the anchor's snapshot spread and `next` counts this check's samples only.
/// From the next check on, the caller passes only samples taken since the reset.
pub fn evaluate(t: &TimingInput) -> Result<TimingVerdict, String> {
    let current = validate(t)?;
    let (prev, history): (Hardening, &[Sample]) = if t.reset.is_some() {
        (Hardening::default(), &[])
    } else {
        (t.prev, &t.samples)
    };
    let state = if t.anchor.is_some() {
        prev.state
    } else {
        State::Learning
    };
    let mut all = history.to_vec();
    all.extend(current.iter().map(|&v| Sample {
        v,
        check: t.check.clone(),
    }));
    let next = harden::next(prev, t.anchor.is_some(), &all, &t.hardening);

    let value = median(&current).ok_or("no value")?;
    let hist: Vec<f64> = history.iter().map(|s| s.v).collect();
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
    let over = |shift: f64, rel: f64| shift.abs() >= t.floor.ms && rel.abs() >= t.floor.relative;

    // Against the centre: the range rules.
    let shift = range.map(|r| value - r.centre);
    let relative = range.map(|r| relative_to(value - r.centre, r.centre));
    let range_over = matches!((shift, relative), (Some(s), Some(r)) if over(s, r));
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
        Some(r) => (range_over && value > r.high, range_over && value < r.low),
        None => (false, false),
    };

    // Against the window: the rank test and its Hodges–Lehmann shift.
    let rank: Option<RankTest> = (current.len() >= MIN_RANK_SAMPLES
        && window.len() >= MIN_RANK_WINDOW)
        .then(|| mann_whitney(window, &current))
        .flatten();
    let hl = rank.and_then(|_| hodges_lehmann(window, &current));
    let hl_over = match (hl, median(window)) {
        (Some(h), Some(base)) => over(h, relative_to(h, base)),
        _ => false,
    };
    // A rank arm only strengthens a verdict in its own direction against the centre: slower
    // needs this check over the floor above the centre, faster over the floor below it.
    let side = centre.map_or(0.0, |c| value - c);
    let (rank_slower, rank_faster) = match (rank, hl) {
        (Some(r), Some(h)) if hl_over && range_over => (
            (h > 0.0 && side > 0.0).then_some(r.p_greater),
            (h < 0.0 && side < 0.0).then_some(r.p_less),
        ),
        _ => (None, None),
    };

    let verdict =
        if (above && outside.above >= RECENT_LIKELY) || rank_slower.is_some_and(|p| p < P_LIKELY) {
            Verdict::Likely
        } else if above || rank_slower.is_some_and(|p| p < P_POSSIBLE) {
            Verdict::Possible
        } else if below || rank_faster.is_some_and(|p| p < P_LIKELY) {
            Verdict::Faster
        } else {
            Verdict::Ok
        };
    // The rank test is cited only when it is significant in the verdict's direction.
    let cited = match verdict {
        Verdict::Likely | Verdict::Possible => rank_slower.filter(|&p| p < P_POSSIBLE),
        Verdict::Faster => rank_faster.filter(|&p| p < P_LIKELY),
        Verdict::Ok => None,
    };
    let evidence = Evidence {
        rank: cited.zip(hl),
        outside,
        window: window.len(),
        floor: t.floor,
    };
    let say = say(&t.metric, verdict, value, range, relative, &evidence);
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
        hodges_lehmann: hl,
        p_greater: rank.map(|r| r.p_greater),
        p_less: rank.map(|r| r.p_less),
        outside,
        say,
    })
}

/// What a sentence cites: the rank test's p and shift (when significant in the verdict's
/// direction), the recent checks, the window's size, the floors.
struct Evidence {
    rank: Option<(f64, f64)>,
    outside: Outside,
    window: usize,
    floor: Floors,
}

fn say(
    metric: &str,
    verdict: Verdict,
    value: f64,
    range: Option<Range>,
    relative: Option<f64>,
    e: &Evidence,
) -> String {
    let Some(r) = range else {
        return format!("ok: {metric} {value:.1} ms, no range yet");
    };
    let label = match verdict {
        Verdict::Ok if value > r.high || value < r.low => {
            return format!(
                "ok: {metric} {value:.1} ms, outside range {:.1}–{:.1} ms but under the floor \
                 ({:.0}% and {:.1} ms)",
                r.low,
                r.high,
                e.floor.relative * 100.0,
                e.floor.ms
            )
        }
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
    let change = match relative {
        Some(rel) if rel.is_finite() => format!("{:+.0}%", rel * 100.0),
        _ => format!("{:+.1} ms", value - r.centre),
    };
    let mut out = format!(
        "{label}: {metric} {change} ({:.1} → {value:.1} ms)",
        r.centre
    );
    if let Some((p, h)) = e.rank {
        out += &format!(
            ", {h:+.1} ms over the last {} samples (Hodges–Lehmann), p = {p:.3}",
            e.window
        );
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
