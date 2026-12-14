//! Robust statistics on timing samples: median, MAD, the Mann–Whitney U rank test and the
//! Hodges–Lehmann shift. Pure and deterministic: no random numbers, no parallel sums, ties broken
//! by value only. The normal approximation uses `exp`, whose last bits may differ between
//! platforms.

/// MAD × this estimates the standard deviation of a normal distribution.
pub const MAD_SCALE: f64 = 1.4826;

/// The rank test is exact (the full permutation distribution, ties included) when both samples
/// together have at most this many values; above it, the normal approximation.
pub const EXACT_MAX: usize = 60;

/// Every value is a finite number, zero or more (a duration); `what` names the list in the error.
pub fn check_samples(xs: &[f64], what: &str) -> Result<(), String> {
    for (i, &x) in xs.iter().enumerate() {
        if !x.is_finite() {
            return Err(format!("{what}[{i}] is not a finite number"));
        }
        if x < 0.0 {
            return Err(format!("{what}[{i}] is negative ({x})"));
        }
    }
    Ok(())
}

fn sorted(xs: &[f64]) -> Vec<f64> {
    let mut v = xs.to_vec();
    v.sort_by(f64::total_cmp);
    v
}

/// The median; the mean of the middle two for an even count. `None` for no values or any value
/// that is not finite.
pub fn median(xs: &[f64]) -> Option<f64> {
    if xs.is_empty() || xs.iter().any(|x| !x.is_finite()) {
        return None;
    }
    let v = sorted(xs);
    let n = v.len();
    Some(if n % 2 == 1 {
        v[n / 2]
    } else {
        (v[n / 2 - 1] + v[n / 2]) / 2.0
    })
}

/// The median absolute deviation from the median (unscaled).
pub fn mad(xs: &[f64]) -> Option<f64> {
    let m = median(xs)?;
    let dev: Vec<f64> = xs.iter().map(|x| (x - m).abs()).collect();
    median(&dev)
}

/// MAD × 1.4826: a spread that one outlier cannot move far.
pub fn robust_spread(xs: &[f64]) -> Option<f64> {
    mad(xs).map(|m| m * MAD_SCALE)
}

/// The Hodges–Lehmann shift of `cur` over `base`: the median of every difference `c − b`.
pub fn hodges_lehmann(base: &[f64], cur: &[f64]) -> Option<f64> {
    let diffs: Vec<f64> = cur
        .iter()
        .flat_map(|c| base.iter().map(move |b| c - b))
        .collect();
    median(&diffs)
}

/// The result of a one-sided Mann–Whitney U test of `cur` against `base`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RankTest {
    /// U of `cur`: its rank sum minus n(n + 1)/2 (ties take their mid-rank).
    pub u: f64,
    /// P(U ≥ observed) under no difference: small when `cur` is slower.
    pub p_greater: f64,
    /// P(U ≤ observed) under no difference: small when `cur` is faster.
    pub p_less: f64,
    /// The exact permutation distribution, or the normal approximation.
    pub exact: bool,
}

/// Each value's rank in `all`, doubled so that mid-ranks of ties stay whole numbers, and the
/// size of each group of ties.
fn doubled_ranks(all: &[f64]) -> (Vec<u64>, Vec<u64>) {
    let mut idx: Vec<usize> = (0..all.len()).collect();
    idx.sort_by(|&a, &b| all[a].total_cmp(&all[b]));
    let mut ranks = vec![0u64; all.len()];
    let mut ties = Vec::new();
    let mut i = 0;
    while i < idx.len() {
        let mut j = i;
        while j + 1 < idx.len() && all[idx[j + 1]] == all[idx[i]] {
            j += 1;
        }
        // Ranks i+1 ..= j+1 share their mean; doubled: (i + 1) + (j + 1).
        let r = (i + j + 2) as u64;
        for &k in &idx[i..=j] {
            ranks[k] = r;
        }
        ties.push((j - i + 1) as u64);
        i = j + 1;
    }
    (ranks, ties)
}

/// One-sided Mann–Whitney U of `cur` against `base`: exact for up to [`EXACT_MAX`] values in
/// all, the normal approximation (tie- and continuity-corrected) above. `None` when either side
/// is empty or a value is not finite.
pub fn mann_whitney(base: &[f64], cur: &[f64]) -> Option<RankTest> {
    if base.len() + cur.len() <= EXACT_MAX {
        mann_whitney_exact(base, cur)
    } else {
        mann_whitney_normal(base, cur)
    }
}

fn valid(base: &[f64], cur: &[f64]) -> bool {
    !base.is_empty() && !cur.is_empty() && base.iter().chain(cur).all(|x| x.is_finite())
}

/// The exact test: every way to pick |cur| of the pooled values, counted by their (doubled)
/// rank sum, so ties are handled exactly. The arrangements are counted in f64: above 2^53
/// (C(60, 30) is about 1.2e17) a count is rounded, a relative error near 1e-16. Its cost grows
/// with the cube of the total times the smaller side (about 7 million steps at 60 values): meant
/// for [`EXACT_MAX`] values or fewer.
pub fn mann_whitney_exact(base: &[f64], cur: &[f64]) -> Option<RankTest> {
    if !valid(base, cur) {
        return None;
    }
    let all: Vec<f64> = base.iter().chain(cur).copied().collect();
    let (ranks, _) = doubled_ranks(&all);
    let (n1, n2) = (base.len(), cur.len());
    let total: u64 = ranks.iter().sum();
    let s2: u64 = ranks[n1..].iter().sum();
    // Count subsets of the smaller size m; the other side's sum is total − this one's.
    let m = n1.min(n2);
    let mut ways = vec![vec![0f64; total as usize + 1]; m + 1];
    ways[0][0] = 1.0;
    for &r in &ranks {
        let r = r as usize;
        for k in (1..=m).rev() {
            for s in (r..=total as usize).rev() {
                let w = ways[k - 1][s - r];
                if w != 0.0 {
                    ways[k][s] += w;
                }
            }
        }
    }
    let dist = &ways[m];
    let all_ways: f64 = dist.iter().sum();
    // The sum of the side whose distribution was counted.
    let (observed, counted_is_cur) = if m == n2 {
        (s2, true)
    } else {
        (total - s2, false)
    };
    let le: f64 = dist[..=observed as usize].iter().sum();
    let ge: f64 = dist[observed as usize..].iter().sum();
    let (p_greater, p_less) = if counted_is_cur { (ge, le) } else { (le, ge) };
    Some(RankTest {
        u: s2 as f64 / 2.0 - (n2 * (n2 + 1)) as f64 / 2.0,
        p_greater: (p_greater / all_ways).min(1.0),
        p_less: (p_less / all_ways).min(1.0),
        exact: true,
    })
}

/// The normal approximation, with the tie correction of the variance and a continuity
/// correction of 0.5. All values tied: no evidence either way (both p = 1).
pub fn mann_whitney_normal(base: &[f64], cur: &[f64]) -> Option<RankTest> {
    if !valid(base, cur) {
        return None;
    }
    let all: Vec<f64> = base.iter().chain(cur).copied().collect();
    let (ranks, ties) = doubled_ranks(&all);
    let (n1, n2) = (base.len() as f64, cur.len() as f64);
    let n = n1 + n2;
    let s2: u64 = ranks[base.len()..].iter().sum();
    let u = s2 as f64 / 2.0 - n2 * (n2 + 1.0) / 2.0;
    let mean = n1 * n2 / 2.0;
    let tie: f64 = ties.iter().map(|&t| (t * t * t - t) as f64).sum();
    let var = n1 * n2 / 12.0 * ((n + 1.0) - tie / (n * (n - 1.0)));
    let (p_greater, p_less) = if var <= 0.0 {
        (1.0, 1.0)
    } else {
        let sd = var.sqrt();
        (
            upper_tail((u - mean - 0.5) / sd),
            upper_tail(-(u - mean + 0.5) / sd),
        )
    };
    Some(RankTest {
        u,
        p_greater: p_greater.clamp(0.0, 1.0),
        p_less: p_less.clamp(0.0, 1.0),
        exact: false,
    })
}

/// P(Z ≥ z) for a standard normal Z.
pub fn upper_tail(z: f64) -> f64 {
    0.5 * erfc(z / std::f64::consts::SQRT_2)
}

/// The complementary error function: Numerical Recipes' `erfcc` (Press et al.), a Chebyshev
/// fit with a fractional error under 1.2e-7 everywhere.
fn erfc(x: f64) -> f64 {
    let z = x.abs();
    let t = 1.0 / (1.0 + 0.5 * z);
    let poly = -z * z - 1.265_512_23
        + t * (1.000_023_68
            + t * (0.374_091_96
                + t * (0.096_784_18
                    + t * (-0.186_288_06
                        + t * (0.278_868_07
                            + t * (-1.135_203_98
                                + t * (1.488_515_87 + t * (-0.822_152_23 + t * 0.170_872_77))))))));
    let r = t * poly.exp();
    if x >= 0.0 {
        r
    } else {
        2.0 - r
    }
}

#[cfg(test)]
#[path = "stats_tests.rs"]
mod tests;
