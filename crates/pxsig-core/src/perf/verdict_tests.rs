use super::*;

/// Samples alternating around `c` by ±`d`, `per` per check.
fn hist(n: usize, c: f64, d: f64, per: usize) -> Vec<Sample> {
    (0..n)
        .map(|i| Sample {
            v: if i % 2 == 0 { c - d } else { c + d },
            check: format!("c{}", i / per),
        })
        .collect()
}

fn input(current: &[f64]) -> TimingInput {
    TimingInput {
        metric: "ms.mount".into(),
        check: "now".into(),
        anchor: Some(Anchor {
            centre: 12.4,
            spread: 0.9,
        }),
        samples: hist(24, 12.4, 0.6, 6),
        current: current.to_vec(),
        calib: None,
        recent: vec![],
        prev: Hardening::default(),
        reset: None,
        floor: Floors::default(),
        hardening: Rule::default(),
    }
}

#[test]
fn a_value_inside_the_range_is_ok() {
    let v = evaluate(&input(&[12.9])).unwrap();
    assert_eq!(v.verdict, Verdict::Ok);
    assert_eq!(v.test, "range");
    assert_eq!(v.state, State::Learning);
    // The learned spread, 0.6 × 1.4826, is over half the snapshot (0.45) and the absolute
    // floor (2 ms / k = 0.4).
    let r = v.range.unwrap();
    assert_eq!((r.centre, r.k), (12.4, 5.0));
    assert!((r.spread - 0.6 * stats::MAD_SCALE).abs() < 1e-12);
    assert!((r.high - (12.4 + 5.0 * 0.6 * stats::MAD_SCALE)).abs() < 1e-12);
    assert_eq!(v.say, "ok: ms.mount 12.9 ms, range 8.0–16.8 ms");
}

#[test]
fn one_sample_outside_the_range_is_possible_then_likely_after_three_of_five() {
    let mut t = input(&[30.0]);
    let v = evaluate(&t).unwrap();
    assert_eq!(v.verdict, Verdict::Possible);
    assert_eq!(
        v.say,
        "possible regression: ms.mount +142% (12.4 → 30.0 ms), outside range in 1 of 1 runs"
    );
    t.recent = vec![12.0, 29.0, 31.0, 12.5];
    let v = evaluate(&t).unwrap();
    assert_eq!(v.verdict, Verdict::Likely);
    assert_eq!(
        v.outside,
        Outside {
            above: 3,
            below: 0,
            of: 5
        }
    );
    assert!(v.say.ends_with("outside range in 3 of 5 runs"), "{}", v.say);
    // Only the last four previous checks count.
    t.recent = vec![29.0, 31.0, 12.0, 12.0, 12.0, 12.5];
    assert_eq!(evaluate(&t).unwrap().verdict, Verdict::Possible);
}

#[test]
fn hardened_narrows_the_range_to_three_spreads() {
    let mut t = input(&[16.0]);
    assert_eq!(evaluate(&t).unwrap().verdict, Verdict::Ok);
    t.prev = Hardening {
        state: State::Hardened,
        out_of_band: 0,
    };
    let v = evaluate(&t).unwrap();
    assert_eq!(v.state, State::Hardened);
    assert_eq!(v.range.unwrap().k, 3.0);
    assert_eq!(v.verdict, Verdict::Possible);
}

#[test]
fn the_effect_floor_holds_back_small_changes() {
    // A tight spread and no absolute floor: 13.0 is far outside a 12.4 ± 0.03 range, but +0.6 ms
    // is under the 2 ms floor.
    let mut t = input(&[13.0]);
    t.samples = hist(24, 12.4, 0.0, 6);
    t.anchor = Some(Anchor {
        centre: 12.4,
        spread: 0.0,
    });
    t.floor = Floors {
        relative: 0.2,
        ms: 2.0,
        spread: Some(0.0),
    };
    let v = evaluate(&t).unwrap();
    assert!(v.value > v.range.unwrap().high);
    assert_eq!(v.verdict, Verdict::Ok);
    // Over the absolute floor but under the relative one (+16%): still ok.
    t.anchor = Some(Anchor {
        centre: 100.0,
        spread: 0.0,
    });
    t.samples = hist(24, 100.0, 0.0, 6);
    t.current = vec![116.0];
    assert_eq!(evaluate(&t).unwrap().verdict, Verdict::Ok);
    t.current = vec![121.0];
    assert_eq!(evaluate(&t).unwrap().verdict, Verdict::Possible);
}

#[test]
fn zero_centre_compares_by_the_absolute_floor() {
    // tbt: no long tasks so far, all zeros. The range is never narrower than ± the 20 ms floor.
    let mut t = input(&[60.0]);
    t.metric = "tbt".into();
    t.anchor = Some(Anchor {
        centre: 0.0,
        spread: 0.0,
    });
    t.samples = hist(24, 0.0, 0.0, 6);
    t.floor = Floors {
        relative: 0.2,
        ms: 20.0,
        spread: None,
    };
    let v = evaluate(&t).unwrap();
    assert_eq!(v.relative, Some(f64::INFINITY));
    assert_eq!(v.verdict, Verdict::Possible);
    assert_eq!(
        v.say,
        "possible regression: tbt +60.0 ms (0.0 → 60.0 ms), outside range in 1 of 1 runs"
    );
    t.current = vec![0.0];
    assert_eq!(evaluate(&t).unwrap().verdict, Verdict::Ok);
    assert_eq!(evaluate(&t).unwrap().relative, Some(0.0));
}

#[test]
fn faster_is_information() {
    let mut t = input(&[1.0]);
    t.anchor = Some(Anchor {
        centre: 40.0,
        spread: 1.0,
    });
    t.samples = hist(24, 40.0, 1.0, 6);
    let v = evaluate(&t).unwrap();
    assert_eq!(v.verdict, Verdict::Faster);
    assert_eq!(
        v.say,
        "faster: ms.mount -98% (40.0 → 1.0 ms), outside range in 1 of 1 runs"
    );
}

#[test]
fn the_rank_test_with_four_or_more_samples() {
    // 30 window samples around 12.4; this check's 5 samples clearly slower.
    let mut t = input(&[18.0, 18.4, 17.6, 18.9, 18.2]);
    t.samples = (0..30)
        .map(|i| Sample {
            v: 12.0 + (i * 7 % 30) as f64 * 0.03,
            check: format!("c{}", i / 6),
        })
        .collect();
    let v = evaluate(&t).unwrap();
    assert_eq!(v.test, "rank");
    assert!(v.p_greater.unwrap() < 0.01);
    assert_eq!(v.verdict, Verdict::Likely);
    assert!(
        v.say.starts_with("likely regression: ms.mount +"),
        "{}",
        v.say
    );
    assert!(
        v.say
            .contains("ms over the last 30 samples (Hodges–Lehmann), p = 0.000"),
        "{}",
        v.say
    );
    // Three samples: back to the range test.
    t.current = vec![18.0, 18.4, 17.6];
    assert_eq!(evaluate(&t).unwrap().test, "range");
    // The same shift spread through the window: no significance, ok.
    t.current = vec![12.1, 12.5, 12.9, 12.3];
    let v = evaluate(&t).unwrap();
    assert_eq!(v.test, "rank");
    assert_eq!(v.verdict, Verdict::Ok);
}

#[test]
fn rank_significance_needs_the_floor_too() {
    // Significant (p < 0.01) but only +1 ms: ok.
    let mut t = input(&[13.4, 13.5, 13.45, 13.55, 13.6]);
    t.samples = (0..30)
        .map(|i| Sample {
            v: 12.0 + (i * 7 % 30) as f64 * 0.03,
            check: format!("c{}", i / 6),
        })
        .collect();
    let v = evaluate(&t).unwrap();
    assert!(v.p_greater.unwrap() < 0.01);
    assert_eq!(v.verdict, Verdict::Ok);
}

#[test]
fn no_anchor_learns_a_centre_and_never_hardens() {
    let mut t = input(&[12.0]);
    t.anchor = None;
    t.prev = Hardening {
        state: State::Hardened,
        out_of_band: 0,
    };
    let v = evaluate(&t).unwrap();
    assert_eq!(v.state, State::Learning);
    assert_eq!(v.next, Hardening::default());
    assert_eq!(v.range.unwrap().centre, 12.4);
    // Nothing at all yet: no range, ok.
    t.samples.clear();
    let v = evaluate(&t).unwrap();
    assert_eq!(v.range, None);
    assert_eq!(v.verdict, Verdict::Ok);
    assert_eq!(v.say, "ok: ms.mount 12.0 ms, no range yet");
}

#[test]
fn the_anchor_snapshot_gives_a_fresh_store_a_range() {
    let mut t = input(&[30.0]);
    t.samples.clear();
    t.anchor = Some(Anchor {
        centre: 12.4,
        spread: 3.0,
    });
    let r = evaluate(&t).unwrap().range.unwrap();
    assert_eq!(r.spread, 3.0);
    // With history, the learned spread is used but never below half the snapshot.
    t.samples = hist(24, 12.4, 0.0, 6);
    t.floor.spread = Some(0.0);
    assert_eq!(evaluate(&t).unwrap().range.unwrap().spread, 1.5);
}

#[test]
fn next_state_counts_this_check_and_a_reset_returns_to_learning() {
    let mut t = input(&[12.0]);
    t.samples = hist(19, 12.4, 0.6, 5);
    // 19 + this one = 20 samples over 5 checks.
    let v = evaluate(&t).unwrap();
    assert_eq!(v.state, State::Learning);
    assert_eq!(v.next.state, State::Hardened);
    t.prev = v.next;
    t.reset = Some(Reset::Anchor);
    let v = evaluate(&t).unwrap();
    assert_eq!(v.state, State::Learning);
    assert_eq!(v.range.unwrap().k, 5.0);
    // The samples from before the reset are not counted: Learning stays until the criteria are
    // met again, and the range falls back to the anchor's snapshot spread.
    assert_eq!(v.next, Hardening::default());
    assert_eq!(v.range.unwrap().spread, 0.9);
    for r in [Reset::Env, Reset::React] {
        t.reset = Some(r);
        assert_eq!(evaluate(&t).unwrap().state, State::Learning);
    }
}

#[test]
fn calibration_normalises_this_checks_samples() {
    let mut t = input(&[20.0]);
    t.calib = Some(Calib {
        now: 80.0,
        reference: 41.2,
    });
    let v = evaluate(&t).unwrap();
    assert!((v.current[0] - 10.3).abs() < 1e-9);
    assert_eq!(v.verdict, Verdict::Ok);
    assert!((normalise(10.0, 20.0, 40.0).unwrap() - 20.0).abs() < 1e-12);
    assert!(normalise(10.0, 0.0, 40.0).is_err());
    assert!(normalise(10.0, 20.0, f64::INFINITY).is_err());
    assert!(normalise(f64::NAN, 20.0, 40.0).is_err());
}

#[test]
fn env_key_parts() {
    assert_eq!(calib_bucket(41.2), Ok(5));
    assert_eq!(calib_bucket(45.3), Ok(6));
    assert_eq!(calib_bucket(1.0), Ok(0));
    assert!(calib_bucket(0.0).is_err());
    assert!(calib_bucket(f64::NAN).is_err());
    let classes: Vec<_> = [0, 1, 2, 4, 5, 8].map(concurrency_class).into();
    assert_eq!(classes, ["1", "1", "2-4", "2-4", "5+", "5+"]);
}

#[test]
fn bad_input_is_refused() {
    let mut t = input(&[]);
    assert_eq!(
        evaluate(&t).unwrap_err(),
        "ms.mount: no samples in this check"
    );
    t.current = vec![f64::NAN];
    assert!(evaluate(&t).unwrap_err().contains("current[0]"));
    t.current = vec![f64::INFINITY];
    assert!(evaluate(&t).is_err());
    t.current = vec![1.0];
    t.samples[3].v = f64::NEG_INFINITY;
    assert!(evaluate(&t).unwrap_err().contains("samples[3]"));
    t.samples[3].v = 1.0;
    t.recent = vec![-1.0];
    assert!(evaluate(&t).unwrap_err().contains("recent[0]"));
    t.recent.clear();
    t.anchor = Some(Anchor {
        centre: f64::NAN,
        spread: 1.0,
    });
    assert!(evaluate(&t).is_err());
    t.anchor = None;
    t.floor.ms = f64::INFINITY;
    assert!(evaluate(&t).is_err());
}

#[test]
fn counts_are_exact_and_cls_to_a_hundredth() {
    let m = |xs: &[(&str, f64)]| -> BTreeMap<String, f64> {
        xs.iter().map(|(k, v)| (k.to_string(), *v)).collect()
    };
    let anchor = m(&[
        ("mount.commits", 2.0),
        ("mount.rendered", 37.0),
        ("cls", 0.12),
    ]);
    assert_eq!(counts(&anchor, &anchor), Ok(vec![]));
    assert_eq!(
        counts(
            &anchor,
            &m(&[
                ("mount.commits", 2.0),
                ("mount.rendered", 37.0),
                ("cls", 0.1249)
            ])
        ),
        Ok(vec![])
    );
    let changed = counts(
        &anchor,
        &m(&[("mount.commits", 3.0), ("cls", 0.13), ("unmounted", 0.0)]),
    )
    .unwrap();
    let names: Vec<_> = changed.iter().map(|c| c.metric.as_str()).collect();
    assert_eq!(
        names,
        ["cls", "mount.commits", "mount.rendered", "unmounted"]
    );
    assert_eq!(changed[2].after, None);
    assert_eq!(changed[3].before, None);
    assert!(counts(&anchor, &m(&[("cls", f64::NAN)])).is_err());
}

#[test]
fn the_same_input_gives_the_same_answer() {
    let t = input(&[18.0, 18.4, 17.6, 18.9, 18.2]);
    let a = serde_json::to_string(&evaluate(&t).unwrap()).unwrap();
    let b = serde_json::to_string(&evaluate(&t.clone()).unwrap()).unwrap();
    assert_eq!(a, b);
}

/// 30 window samples from `lo` up in steps of 0.03, 6 per check.
fn window(lo: f64) -> Vec<Sample> {
    (0..30)
        .map(|i| Sample {
            v: lo + (i * 7 % 30) as f64 * 0.03,
            check: format!("c{}", i / 6),
        })
        .collect()
}

#[test]
fn rank_mode_never_hides_creep_against_the_anchor() {
    // The window has crept to about 16.4 ms from an anchor of 10; this check matches the window.
    let mut t = input(&[16.2, 16.5, 16.4, 16.7]);
    t.anchor = Some(Anchor {
        centre: 10.0,
        spread: 0.5,
    });
    t.samples = window(16.0);
    t.recent = vec![16.3, 16.5, 16.4, 16.6];
    t.prev = Hardening {
        state: State::Hardened,
        out_of_band: 0,
    };
    let v = evaluate(&t).unwrap();
    assert_eq!(v.test, "rank");
    assert!(v.hodges_lehmann.unwrap().abs() < 2.0);
    assert_eq!(v.verdict, Verdict::Likely);
    assert!(
        v.say
            .starts_with("likely regression: ms.mount +64% (10.0 → 16.4 ms), "),
        "{}",
        v.say
    );
    assert!(v.say.ends_with("outside range in 5 of 5 runs"), "{}", v.say);
    // The same data with one sample (range mode) gives the same verdict.
    t.current = vec![16.45];
    assert_eq!(evaluate(&t).unwrap().verdict, Verdict::Likely);
    // One check only: possible, in both modes.
    t.recent.clear();
    assert_eq!(evaluate(&t).unwrap().verdict, Verdict::Possible);
    t.current = vec![16.2, 16.5, 16.4, 16.7];
    assert_eq!(evaluate(&t).unwrap().verdict, Verdict::Possible);
}

#[test]
fn the_rank_sentence_reports_the_value_against_the_anchor_and_labels_the_shift() {
    let mut t = input(&[20.0, 20.5, 19.8, 20.2]);
    t.anchor = Some(Anchor {
        centre: 10.0,
        spread: 0.5,
    });
    t.samples = window(12.0);
    let v = evaluate(&t).unwrap();
    assert_eq!(v.value, 20.1);
    assert!((v.relative.unwrap() - 1.01).abs() < 1e-9);
    let hl = v.hodges_lehmann.unwrap();
    assert!(hl > 7.0 && hl < 9.0, "{hl}");
    assert_eq!(
        v.say,
        format!(
            "likely regression: ms.mount +101% (10.0 → 20.1 ms), {hl:+.1} ms over the last 30 \
             samples (Hodges–Lehmann), p = 0.000, outside range in 1 of 1 runs"
        )
    );
}

#[test]
fn a_rank_shift_raises_a_verdict_inside_the_anchored_range() {
    // A wide anchored range (Learning, k = 5, the spread raised to half the snapshot's 3: 4.9–19.9
    // ms); the window sits at 12, this check at 17: significant and over both floors, though inside
    // the range.
    let mut t = input(&[17.0, 17.2, 16.9, 17.1]);
    t.anchor = Some(Anchor {
        centre: 12.4,
        spread: 3.0,
    });
    t.samples = window(12.0);
    let v = evaluate(&t).unwrap();
    assert!(v.value < v.range.unwrap().high);
    assert_eq!(v.outside.above, 0);
    assert_eq!(v.verdict, Verdict::Likely);
}

#[test]
fn a_rank_arm_never_flips_the_direction_against_the_anchor() {
    // Faster than the anchor (below its range) but slower than a window that sped up further:
    // the range's `faster` stands.
    let mut t = input(&[7.5, 7.6, 7.7, 7.6]);
    t.anchor = Some(Anchor {
        centre: 10.0,
        spread: 0.5,
    });
    t.prev = Hardening {
        state: State::Hardened,
        out_of_band: 0,
    };
    t.samples = window(5.0);
    let v = evaluate(&t).unwrap();
    assert!(v.hodges_lehmann.unwrap() > 2.0);
    assert!(v.p_greater.unwrap() < 0.01);
    assert_eq!(v.verdict, Verdict::Faster);
    assert_eq!(
        v.say,
        "faster: ms.mount -24% (10.0 → 7.6 ms), outside range in 1 of 1 runs"
    );
    // Above the anchor but faster than a window that crept up: no `faster`, and inside the range
    // nothing else either.
    t.samples = window(16.0);
    t.current = vec![10.4, 10.5, 10.6, 10.5];
    let v = evaluate(&t).unwrap();
    assert!(v.p_less.unwrap() < 0.01);
    assert_eq!(v.verdict, Verdict::Ok);
    assert_eq!(v.say, "ok: ms.mount 10.5 ms, range 8.0–12.0 ms");
}

#[test]
fn a_range_verdict_does_not_cite_an_insignificant_rank_test() {
    let mut t = input(&[16.2, 16.5, 16.4, 16.7]);
    t.anchor = Some(Anchor {
        centre: 10.0,
        spread: 0.5,
    });
    t.samples = window(16.0);
    let v = evaluate(&t).unwrap();
    assert!(v.p_greater.unwrap() > 0.05);
    assert_eq!(v.verdict, Verdict::Possible);
    assert!(!v.say.contains("Hodges"), "{}", v.say);
}

#[test]
fn ok_outside_the_range_says_it_is_under_the_floor() {
    let mut t = input(&[115.0]);
    t.anchor = Some(Anchor {
        centre: 100.0,
        spread: 3.0,
    });
    t.samples = hist(24, 100.0, 0.0, 6);
    let v = evaluate(&t).unwrap();
    assert_eq!(v.verdict, Verdict::Ok);
    let r = v.range.unwrap();
    assert!(v.value > r.high);
    assert_eq!(
        v.say,
        format!(
            "ok: ms.mount 115.0 ms, outside range {:.1}–{:.1} ms but under the floor (20% and \
             2.0 ms)",
            r.low, r.high
        )
    );
}

#[test]
fn a_rank_arm_needs_the_floor_against_the_anchor() {
    // At the anchor, after a speed-up that was never re-anchored: the window shift is large and
    // significant, but this check is the value a person approved.
    let mut t = input(&[9.95, 10.02, 10.1, 10.0]);
    t.anchor = Some(Anchor {
        centre: 10.0,
        spread: 0.5,
    });
    t.prev = Hardening {
        state: State::Hardened,
        out_of_band: 0,
    };
    t.samples = window(5.0);
    let v = evaluate(&t).unwrap();
    assert!(v.p_greater.unwrap() < 0.01);
    assert_eq!(v.verdict, Verdict::Ok);
    assert_eq!(v.say, "ok: ms.mount 10.0 ms, range 8.0–12.0 ms");
    // The mirror: at the anchor after a slow-down.
    t.samples = window(16.0);
    t.current = vec![9.9, 10.0, 9.98, 9.96];
    let v = evaluate(&t).unwrap();
    assert!(v.p_less.unwrap() < 0.01);
    assert_eq!(v.verdict, Verdict::Ok);
}

#[test]
fn no_verdict_without_the_floor_against_the_anchor_over_a_grid() {
    // States × window levels × values × sample counts × recent checks: a flagged verdict always
    // has its sign and clears both floors against the anchor (10 ms, floors 20% and 2 ms).
    let mut seen = std::collections::BTreeSet::new();
    for hardened in [false, true] {
        for lo in [4.0, 7.0, 9.5, 10.0, 12.0, 16.0, 20.0] {
            for tenth in (50..=200).step_by(5) {
                let v = tenth as f64 / 10.0;
                for n in [1, 4] {
                    for recent in [vec![], vec![v; 4], vec![10.0; 4]] {
                        let mut t = input(&vec![v; n]);
                        t.current = (0..n).map(|i| v + i as f64 * 0.01).collect();
                        t.anchor = Some(Anchor {
                            centre: 10.0,
                            spread: 0.5,
                        });
                        if hardened {
                            t.prev.state = State::Hardened;
                        }
                        t.samples = window(lo);
                        t.recent = recent;
                        let r = evaluate(&t).unwrap();
                        let d = r.value - 10.0;
                        let clears = d.abs() >= 2.0 && d.abs() / 10.0 >= 0.2;
                        match r.verdict {
                            Verdict::Likely | Verdict::Possible => {
                                assert!(d > 0.0 && clears, "{:?} {}", r.verdict, r.say);
                                assert!(r.say.contains('+'), "{}", r.say);
                            }
                            Verdict::Faster => assert!(d < 0.0 && clears, "{}", r.say),
                            Verdict::Ok => {}
                        }
                        seen.insert((format!("{:?}", r.verdict), r.test));
                    }
                }
            }
        }
    }
    // Every verdict is reached, in both modes.
    for v in ["Ok", "Possible", "Likely", "Faster"] {
        for test in ["range", "rank"] {
            assert!(
                seen.contains(&(v.to_string(), test)),
                "{v} {test}: {seen:?}"
            );
        }
    }
}
