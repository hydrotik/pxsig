//! Hardening: a timing metric starts Learning (a signal that never fails a check) and becomes
//! Hardened once enough evidence has built up (design P3, P6). Each metric, each environment key,
//! has its own state; the caller stores it after every check and passes it back the next time.

use serde::{Deserialize, Serialize};

use super::stats::mad;

/// The state of one metric's range.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    /// The default, and the state with no anchor: the range is wide (k = 5) and never fails.
    #[default]
    Learning,
    /// The range is narrow (k = 3) and a likely regression can fail a check.
    Hardened,
}

/// What the caller stores between checks.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Hardening {
    #[serde(default)]
    pub state: State,
    /// Hardened only: checks in a row whose spread was out of the stability band.
    #[serde(default)]
    pub out_of_band: u32,
}

/// Why a metric goes back to Learning whatever its evidence.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Reset {
    /// A person approved a new anchor.
    Anchor,
    /// The environment key is new.
    Env,
    /// React's major version or build (development, production) changed.
    React,
}

/// The criteria (project config `perf.hardening`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Rule {
    /// Samples since the anchor, at least.
    pub min_samples: usize,
    /// Distinct checks those samples come from, at least.
    pub min_checks: usize,
    /// The MAD of the last [`STABLE_LAST`] samples over the MAD of all of them, inside this band.
    pub stable_band: [f64; 2],
}

impl Default for Rule {
    fn default() -> Self {
        Self {
            min_samples: 20,
            min_checks: 3,
            stable_band: [0.8, 1.25],
        }
    }
}

/// The stability window: the last this many samples.
pub const STABLE_LAST: usize = 10;
/// A Hardened metric whose spread is out of the band this many checks in a row goes back to
/// Learning.
pub const OUT_OF_BAND_LIMIT: u32 = 3;

/// One timing sample, normalised, and the check it came from.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Sample {
    pub v: f64,
    pub check: String,
}

impl Rule {
    /// The criteria must be usable: a band of two finite numbers, low ≤ high.
    pub fn validate(&self) -> Result<(), String> {
        let [lo, hi] = self.stable_band;
        if !(lo.is_finite() && hi.is_finite() && 0.0 <= lo && lo <= hi) {
            return Err(format!("hardening.stableBand [{lo}, {hi}] is not a band"));
        }
        Ok(())
    }
}

/// Is the spread stable: the MAD of the last [`STABLE_LAST`] values within the band of the MAD
/// of all of them? Both zero (every value the same) is stable; one of them zero is not. `None`
/// with fewer than [`STABLE_LAST`] values.
pub fn stable(values: &[f64], band: [f64; 2]) -> Option<bool> {
    if values.len() < STABLE_LAST {
        return None;
    }
    let all = mad(values)?;
    let last = mad(&values[values.len() - STABLE_LAST..])?;
    Some(match (all == 0.0, last == 0.0) {
        (true, true) => true,
        (true, false) | (false, true) => false,
        (false, false) => {
            let ratio = last / all;
            band[0] <= ratio && ratio <= band[1]
        }
    })
}

/// Distinct checks among `samples`.
pub fn checks_of(samples: &[Sample]) -> usize {
    let mut ids: Vec<&str> = samples.iter().map(|s| s.check.as_str()).collect();
    ids.sort_unstable();
    ids.dedup();
    ids.len()
}

/// The state after a check: `prev` is the stored state (already reset by the caller's reset
/// reason, if any), `samples` every sample since the anchor including this check's.
pub fn next(prev: Hardening, anchored: bool, samples: &[Sample], rule: &Rule) -> Hardening {
    if !anchored {
        return Hardening::default();
    }
    let values: Vec<f64> = samples.iter().map(|s| s.v).collect();
    let is_stable = stable(&values, rule.stable_band) == Some(true);
    match prev.state {
        State::Learning => {
            let enough = samples.len() >= rule.min_samples && checks_of(samples) >= rule.min_checks;
            Hardening {
                state: if enough && is_stable {
                    State::Hardened
                } else {
                    State::Learning
                },
                out_of_band: 0,
            }
        }
        State::Hardened if is_stable => Hardening {
            state: State::Hardened,
            out_of_band: 0,
        },
        State::Hardened => {
            let n = prev.out_of_band + 1;
            if n >= OUT_OF_BAND_LIMIT {
                Hardening::default()
            } else {
                Hardening {
                    state: State::Hardened,
                    out_of_band: n,
                }
            }
        }
    }
}

#[cfg(test)]
#[path = "harden_tests.rs"]
mod tests;
