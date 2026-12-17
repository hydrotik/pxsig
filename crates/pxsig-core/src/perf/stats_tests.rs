use super::*;

fn close(a: f64, b: f64, tol: f64) -> bool {
    (a - b).abs() <= tol
}

#[test]
fn median_of_odd_even_one_and_unsorted_values() {
    assert_eq!(median(&[3.0, 1.0, 2.0]), Some(2.0));
    assert_eq!(median(&[4.0, 1.0, 3.0, 2.0]), Some(2.5));
    assert_eq!(median(&[7.5]), Some(7.5));
    assert_eq!(median(&[2.0, 2.0, 2.0, 9.0]), Some(2.0));
}

#[test]
fn median_refuses_no_values_and_values_that_are_not_finite() {
    assert_eq!(median(&[]), None);
    assert_eq!(median(&[1.0, f64::NAN, 3.0]), None);
    assert_eq!(median(&[1.0, f64::INFINITY]), None);
    assert_eq!(median(&[f64::NEG_INFINITY]), None);
}

#[test]
fn mad_and_robust_spread_on_a_fixed_vector() {
    // Deviations from the median 4: 3 2 1 0 1 2 3 → MAD 2.
    let xs = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0];
    assert_eq!(mad(&xs), Some(2.0));
    assert_eq!(robust_spread(&xs), Some(2.0 * MAD_SCALE));
}

#[test]
fn one_outlier_barely_moves_the_spread() {
    let clean = [10.0, 11.0, 12.0, 13.0, 14.0, 15.0, 16.0];
    let dirty = [10.0, 11.0, 12.0, 13.0, 14.0, 15.0, 1000.0];
    assert_eq!(median(&clean), median(&dirty));
    assert_eq!(mad(&clean), mad(&dirty));
}

#[test]
fn zero_spread_when_most_values_are_the_same() {
    assert_eq!(mad(&[5.0, 5.0, 5.0, 5.0]), Some(0.0));
    // More than half tied: the MAD is still 0, whatever the rest.
    assert_eq!(mad(&[5.0, 5.0, 5.0, 9.0, 1.0]), Some(0.0));
}

#[test]
fn mad_scale_recovers_a_normal_sigma() {
    // Normal quantiles at (i − 0.5)/n for n = 99 with σ = 2: the scaled MAD is close to 2.
    let n = 99;
    let xs: Vec<f64> = (1..=n)
        .map(|i| 2.0 * probit((i as f64 - 0.5) / n as f64))
        .collect();
    let s = robust_spread(&xs).unwrap();
    assert!(close(s, 2.0, 0.05), "{s}");
}

/// The normal quantile, by bisection on `upper_tail` (tests only).
fn probit(p: f64) -> f64 {
    let (mut lo, mut hi) = (-10.0, 10.0);
    for _ in 0..200 {
        let mid = (lo + hi) / 2.0;
        if 1.0 - upper_tail(mid) < p {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    (lo + hi) / 2.0
}

#[test]
fn upper_tail_matches_the_normal_table() {
    assert!(close(upper_tail(0.0), 0.5, 1e-7));
    assert!(close(upper_tail(1.96), 0.024_997_9, 1e-6));
    assert!(close(upper_tail(2.326_348), 0.01, 1e-6));
    assert!(close(upper_tail(-1.644_854), 0.95, 1e-6));
    assert!(upper_tail(40.0) >= 0.0);
}

#[test]
fn check_samples_rejects_nan_infinity_and_negatives() {
    assert!(check_samples(&[0.0, 1.5], "x").is_ok());
    assert_eq!(
        check_samples(&[1.0, f64::NAN], "current").unwrap_err(),
        "current[1] is not a finite number"
    );
    assert!(check_samples(&[f64::INFINITY], "x").is_err());
    assert!(check_samples(&[f64::NEG_INFINITY], "x").is_err());
    assert_eq!(
        check_samples(&[-0.5], "x").unwrap_err(),
        "x[0] is negative (-0.5)"
    );
}

#[test]
fn hodges_lehmann_is_the_median_pairwise_difference() {
    // Differences: 10-1 10-2 10-3 11-1 11-2 11-3 → 9 8 7 10 9 8 → median 8.5.
    assert_eq!(hodges_lehmann(&[1.0, 2.0, 3.0], &[10.0, 11.0]), Some(8.5));
    // A pure shift is recovered exactly, an outlier in either sample does not move it far.
    let base = [10.0, 11.0, 12.0, 13.0, 14.0];
    let cur: Vec<f64> = base.iter().map(|x| x + 4.0).collect();
    assert_eq!(hodges_lehmann(&base, &cur), Some(4.0));
    let mut cur_out = cur.clone();
    cur_out[0] = 500.0;
    assert_eq!(hodges_lehmann(&base, &cur_out), Some(5.0));
    assert_eq!(hodges_lehmann(&[], &[1.0]), None);
}

#[test]
fn exact_u_with_complete_separation() {
    // 3 v 3, all of cur above: 1 arrangement in C(6,3) = 20.
    let t = mann_whitney(&[1.0, 2.0, 3.0], &[4.0, 5.0, 6.0]).unwrap();
    assert!(t.exact);
    assert_eq!(t.u, 9.0);
    assert!(close(t.p_greater, 1.0 / 20.0, 1e-12));
    assert!(close(t.p_less, 1.0, 1e-12));
    // 5 v 5: 1 in C(10,5) = 252.
    let t = mann_whitney(&[1.0, 2.0, 3.0, 4.0, 5.0], &[6.0, 7.0, 8.0, 9.0, 10.0]).unwrap();
    assert!(close(t.p_greater, 1.0 / 252.0, 1e-12));
    // The other way round: faster.
    let t = mann_whitney(&[6.0, 7.0, 8.0, 9.0, 10.0], &[1.0, 2.0, 3.0, 4.0, 5.0]).unwrap();
    assert_eq!(t.u, 0.0);
    assert!(close(t.p_less, 1.0 / 252.0, 1e-12));
}

#[test]
fn exact_u_on_a_small_table_value() {
    // n1 = 4, n2 = 3, U of cur = 11 (one base value above one cur value): of the C(7,3) = 35
    // arrangements, two have U ≥ 11 (U = 11 and U = 12).
    let t = mann_whitney(&[1.0, 2.0, 3.0, 5.0], &[4.0, 6.0, 7.0]).unwrap();
    assert_eq!(t.u, 11.0);
    assert!(close(t.p_greater, 2.0 / 35.0, 1e-12), "{}", t.p_greater);
}

/// Every subset of size |cur| of the pooled values, by brute force: the exact one-sided p
/// values with mid-ranks (tests only; up to about 16 values).
fn brute(base: &[f64], cur: &[f64]) -> (f64, f64) {
    let all: Vec<f64> = base.iter().chain(cur).copied().collect();
    let (ranks, _) = doubled_ranks(&all);
    let n = all.len();
    let s2: u64 = ranks[base.len()..].iter().sum();
    let (mut ge, mut le, mut total) = (0u64, 0u64, 0u64);
    for mask in 0u32..(1 << n) {
        if mask.count_ones() as usize != cur.len() {
            continue;
        }
        let s: u64 = (0..n)
            .filter(|i| mask & (1 << i) != 0)
            .map(|i| ranks[i])
            .sum();
        total += 1;
        ge += u64::from(s >= s2);
        le += u64::from(s <= s2);
    }
    (ge as f64 / total as f64, le as f64 / total as f64)
}

#[test]
fn exact_u_matches_brute_force_with_ties_and_unequal_sizes() {
    let cases: [(&[f64], &[f64]); 6] = [
        (&[1.0, 1.0, 2.0], &[2.0, 3.0, 3.0]),
        (&[5.0, 5.0, 5.0, 5.0], &[5.0, 6.0]),
        (&[1.0, 2.0, 2.0, 3.0, 3.0, 3.0, 4.0], &[2.0, 3.0, 4.0, 4.0]),
        (&[10.0], &[9.0, 11.0, 12.0, 12.0]),
        (&[3.0, 1.0, 4.0, 1.0, 5.0, 9.0, 2.0, 6.0], &[5.0, 3.0, 5.0]),
        (
            &[2.0, 7.0, 1.0, 8.0, 2.0, 8.0],
            &[1.0, 8.0, 2.0, 8.0, 4.0, 5.0, 9.0],
        ),
    ];
    for (b, c) in cases {
        let t = mann_whitney_exact(b, c).unwrap();
        let (ge, le) = brute(b, c);
        assert!(
            close(t.p_greater, ge, 1e-12),
            "{b:?} {c:?}: {} {ge}",
            t.p_greater
        );
        assert!(close(t.p_less, le, 1e-12), "{b:?} {c:?}: {} {le}", t.p_less);
    }
}

#[test]
fn all_tied_is_no_evidence() {
    let b = [4.0; 6];
    let c = [4.0; 4];
    let t = mann_whitney_exact(&b, &c).unwrap();
    assert_eq!((t.p_greater, t.p_less), (1.0, 1.0));
    let t = mann_whitney_normal(&b, &c).unwrap();
    assert_eq!((t.p_greater, t.p_less), (1.0, 1.0));
}

#[test]
fn tiny_samples_cannot_reach_significance() {
    // One value each: the best p is 1/2.
    let t = mann_whitney(&[1.0], &[100.0]).unwrap();
    assert!(close(t.p_greater, 0.5, 1e-12));
    assert!(mann_whitney(&[], &[1.0]).is_none());
    assert!(mann_whitney(&[1.0], &[]).is_none());
    assert!(mann_whitney(&[1.0, f64::NAN], &[2.0]).is_none());
}

#[test]
fn the_normal_approximation_tracks_the_exact_test() {
    // 30 v 6 with interleaved values: both ways of computing p agree to about 0.01.
    let base: Vec<f64> = (0..30).map(|i| 10.0 + (i * 7 % 30) as f64 * 0.1).collect();
    let cur = [12.1, 12.4, 12.6, 12.75, 12.9, 13.05];
    let e = mann_whitney_exact(&base, &cur).unwrap();
    let n = mann_whitney_normal(&base, &cur).unwrap();
    assert_eq!(e.u, n.u);
    assert!(
        close(e.p_greater, n.p_greater, 0.01),
        "{} {}",
        e.p_greater,
        n.p_greater
    );
    assert!(close(e.p_less, n.p_less, 0.01), "{} {}", e.p_less, n.p_less);
    assert!(e.p_greater < 0.01);
}

#[test]
fn above_the_exact_limit_the_normal_approximation_is_used() {
    let base: Vec<f64> = (0..50).map(|i| i as f64).collect();
    let cur: Vec<f64> = (0..20).map(|i| 30.0 + i as f64).collect();
    let t = mann_whitney(&base, &cur).unwrap();
    assert!(!t.exact);
    assert!(t.p_greater < 1e-4, "{}", t.p_greater);
    // Same distribution, shuffled order: p near the middle.
    let cur: Vec<f64> = (0..20).map(|i| (i * 5 % 50) as f64 + 0.5).collect();
    let t = mann_whitney(&base, &cur).unwrap();
    assert!(t.p_greater > 0.2 && t.p_less > 0.2, "{t:?}");
}

#[test]
fn deterministic_whatever_the_input_order() {
    let b = [3.0, 1.0, 4.0, 1.0, 5.0, 9.0, 2.0, 6.0];
    let c = [5.0, 3.0, 5.0, 8.0];
    let mut b2 = b;
    b2.reverse();
    let mut c2 = c;
    c2.reverse();
    assert_eq!(mann_whitney(&b, &c), mann_whitney(&b2, &c2));
    assert_eq!(hodges_lehmann(&b, &c), hodges_lehmann(&b2, &c2));
}
