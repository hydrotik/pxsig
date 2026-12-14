use super::*;

/// `n` samples, `per` per check, alternating around 10 by ±`d` (a steady spread).
fn steady(n: usize, per: usize, d: f64) -> Vec<Sample> {
    (0..n)
        .map(|i| Sample {
            v: if i % 2 == 0 { 10.0 - d } else { 10.0 + d },
            check: format!("c{}", i / per),
        })
        .collect()
}

const LEARNING: Hardening = Hardening {
    state: State::Learning,
    out_of_band: 0,
};
const HARDENED: Hardening = Hardening {
    state: State::Hardened,
    out_of_band: 0,
};

#[test]
fn no_anchor_is_always_learning() {
    let r = Rule::default();
    assert_eq!(next(HARDENED, false, &steady(40, 5, 1.0), &r), LEARNING);
}

#[test]
fn learning_hardens_with_enough_samples_checks_and_a_stable_spread() {
    let r = Rule::default();
    // 20 samples over 4 checks, steady: hardened.
    assert_eq!(next(LEARNING, true, &steady(20, 5, 1.0), &r), HARDENED);
    // One sample short (a stable set, so only the count holds it back): not yet.
    let more = Rule {
        min_samples: 25,
        ..r
    };
    assert_eq!(next(LEARNING, true, &steady(24, 8, 1.0), &more), LEARNING);
    // 20 samples from 2 checks: not yet.
    assert_eq!(next(LEARNING, true, &steady(20, 10, 1.0), &r), LEARNING);
    // Exactly 3 checks is enough.
    assert_eq!(next(LEARNING, true, &steady(24, 8, 1.0), &r), HARDENED);
}

#[test]
fn an_unstable_spread_keeps_a_metric_learning() {
    let r = Rule::default();
    let mut s = steady(20, 5, 1.0);
    // The last 10 swing four times wider: their MAD is far out of the band.
    for x in s.iter_mut().skip(10) {
        x.v = 10.0 + (x.v - 10.0) * 4.0;
    }
    assert_eq!(
        stable(&s.iter().map(|x| x.v).collect::<Vec<_>>(), r.stable_band),
        Some(false)
    );
    assert_eq!(next(LEARNING, true, &s, &r), LEARNING);
}

#[test]
fn stability_band_edges_and_zero_spread() {
    let band = [0.8, 1.25];
    assert_eq!(stable(&[1.0; 9], band), None);
    // Every value the same: stable.
    assert_eq!(stable(&[3.0; 12], band), Some(true));
    // All values spread, the last ten identical: not stable.
    let mut v: Vec<f64> = (0..10).map(|i| i as f64).collect();
    v.extend([4.5; 10]);
    assert_eq!(stable(&v, band), Some(false));
    // Most values identical (MAD 0), the last ten spread: not stable.
    let mut v = vec![5.0; 30];
    v.extend((0..10).map(|i| i as f64));
    assert_eq!(stable(&v, band), Some(false));
}

#[test]
fn a_hardened_metric_returns_to_learning_after_three_unstable_checks_in_a_row() {
    let r = Rule::default();
    let mut s = steady(30, 5, 1.0);
    for x in s.iter_mut().skip(20) {
        x.v = 10.0 + (x.v - 10.0) * 4.0;
    }
    let one = next(HARDENED, true, &s, &r);
    assert_eq!(
        one,
        Hardening {
            state: State::Hardened,
            out_of_band: 1
        }
    );
    let two = next(one, true, &s, &r);
    assert_eq!(two.out_of_band, 2);
    assert_eq!(next(two, true, &s, &r), LEARNING);
    // A stable check in between clears the count.
    assert_eq!(next(two, true, &steady(30, 5, 1.0), &r), HARDENED);
}

#[test]
fn distinct_checks_are_counted_once() {
    assert_eq!(checks_of(&steady(12, 4, 1.0)), 3);
    assert_eq!(checks_of(&[]), 0);
}

#[test]
fn the_rule_reads_its_config_and_refuses_a_bad_band() {
    let r: Rule = serde_json::from_str(r#"{ "minSamples": 5 }"#).unwrap();
    assert_eq!((r.min_samples, r.min_checks), (5, 3));
    assert!(r.validate().is_ok());
    let bad = Rule {
        stable_band: [1.5, 1.0],
        ..Rule::default()
    };
    assert!(bad.validate().is_err());
    let nan = Rule {
        stable_band: [f64::NAN, 1.0],
        ..Rule::default()
    };
    assert!(nan.validate().is_err());
}
