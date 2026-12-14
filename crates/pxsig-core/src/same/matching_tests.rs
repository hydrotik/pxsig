//! The verdict's element matching on synthetic width groups: colour parts inside an element, the
//! element floor, edge noise, elements whose path shifts between widths, and a property test over
//! shuffled siblings. Every one of them guards against a wrong "same".

use super::tests::{header_rec, member, page, rec, Shot, BLUE, DARK_BLUE};
use super::*;
use crate::text::TextBox;

const RED: [u8; 3] = [220, 38, 38];
const GREEN: [u8; 3] = [22, 163, 74];

/// Delta review finding 1: a change inside an element whose main change is the same everywhere.
/// The header's fill turns blue→dark blue and its 3px bottom border navy→darker navy at every
/// width; at 768 the border turns red instead.
#[test]
fn a_border_recoloured_at_one_width_is_different() {
    const NAVY: [u8; 3] = [0x1E, 0x3A, 0x8A];
    const NAVY2: [u8; 3] = [0x17, 0x25, 0x54];
    let shot = |w: usize, fill, border| Shot {
        img: page(w, &[([0, 0, w, 30], fill), ([0, 27, w, 3], border)]),
        rec: Some(header_rec(w, &[], &[])),
    };
    let at = |w, b| member(w, &shot(w, BLUE, NAVY), &shot(w, DARK_BLUE, b), Some("e1"));
    let v = verdict(&[at(390, NAVY2), at(768, RED), at(1280, NAVY2)]);
    assert_eq!(v.verdict, Call::Different, "{}", v.say);
    assert_eq!(v.open_on.as_deref(), Some("768"));
    assert_eq!(v.members.0[1].1.differs, vec![Differ::Elements]);
    assert_eq!(v.say, "Different at 768: header \"Title\" in other colours");
}

/// What is not compared, pinned: an element of its own with fewer than `MIN_ELEMENT_PX` changed
/// pixels (a 3×3 dot turning red→green at 768 only) is under the floor.
#[test]
fn a_change_under_the_element_floor_is_not_compared() {
    let shot = |w: usize, fill, dot| Shot {
        img: page(w, &[([0, 0, w, 30], fill), ([10, 40, 3, 3], dot)]),
        rec: Some(header_rec(
            w,
            &[("span", "0/1", [10.0, 40.0, 3.0, 3.0])],
            &[],
        )),
    };
    let at = |w, d| member(w, &shot(w, BLUE, RED), &shot(w, DARK_BLUE, d), Some("e1"));
    let v = verdict(&[at(390, RED), at(768, GREEN), at(1280, RED)]);
    assert_eq!(v.verdict, Call::Same, "{}", v.say);
}

/// Known, on the safe side: element pixels include anti-aliased ones, so 20 scattered edge pixels
/// of one run at 768 make it changed there.
#[test]
fn edge_noise_in_one_run_errs_towards_different() {
    let shot = |w: usize, fill, noise: bool| {
        let mut img = page(
            w,
            &[([0, 0, w, 30], fill), ([30, 40, 60, 10], [40, 40, 40])],
        );
        for k in (0..20usize).filter(|_| noise) {
            let (x, y) = (30 + (k * 3) % 60, 40 + (k * 7) % 10);
            let i = (y * w + x) * 4;
            img[i..i + 3].copy_from_slice(&[90, 90, 90]);
        }
        Shot {
            img,
            rec: Some(rec(
                &[
                    ("header", "0/0", [0.0, 0.0, w as f64, 30.0]),
                    ("p", "0/1", [30.0, 40.0, 60.0, 10.0]),
                ],
                &[
                    ("0/0/#0", "Title", &[[4.0, 4.0, 30.0, 10.0]]),
                    ("0/1/#0", "Saved", &[[30.0, 40.0, 60.0, 10.0]]),
                ],
            )),
        }
    };
    let at = |w, n| member(w, &shot(w, BLUE, false), &shot(w, DARK_BLUE, n), Some("e1"));
    let v = verdict(&[at(390, false), at(768, true), at(1280, false)]);
    assert_eq!(v.verdict, Call::Different, "{}", v.say);
    assert_eq!(v.open_on.as_deref(), Some("768"));
}

/// Delta review finding 2: a badge changes at 768 only, where an element rendered earlier in the
/// tree shifts its path (0/1 → 0/2). With no text or key to match it by, it is unmatched at 390
/// and 1280, so the verdict is unsure, never `same`, and nothing claims it is not drawn there.
#[test]
fn an_element_whose_path_shifted_is_unmatched_and_the_verdict_unsure() {
    let shot = |w: usize, fill, badge, extra: bool| {
        let more: Vec<(&str, &str, TextBox)> = if extra {
            vec![
                ("nav", "0/1", [300.0, 40.0, 40.0, 10.0]),
                ("span", "0/2", [10.0, 40.0, 20.0, 10.0]),
            ]
        } else {
            vec![("span", "0/1", [10.0, 40.0, 20.0, 10.0])]
        };
        Shot {
            img: page(w, &[([0, 0, w, 30], fill), ([10, 40, 20, 10], badge)]),
            rec: Some(header_rec(w, &more, &[])),
        }
    };
    let at = |w, b, x| {
        member(
            w,
            &shot(w, BLUE, RED, x),
            &shot(w, DARK_BLUE, b, x),
            Some("e1"),
        )
    };
    let v = verdict(&[
        at(390, RED, false),
        at(768, GREEN, true),
        at(1280, RED, false),
    ]);
    assert_eq!(v.verdict, Call::Unsure, "{}", v.say);
    assert_eq!(
        v.unsure.as_deref(),
        Some(
            "span is not matched unambiguously across 390, 768 and 1280 (no key or text to match \
             it by)"
        )
    );
    assert!(v.members.0.iter().all(|(_, m)| m.not_here.is_empty()));
}

/// The same element under another path is matched by its name (tag and text), so a change of its
/// own at one width is found, not called "not drawn".
#[test]
fn an_element_with_text_is_matched_by_name_across_paths() {
    let shot = |w: usize, fill, badge, extra: bool| {
        let (path, more) = if extra {
            ("0/2", vec![("nav", "0/1", [300.0, 40.0, 40.0, 10.0])])
        } else {
            ("0/1", vec![])
        };
        let mut els = vec![("header", "0/0", [0.0, 0.0, w as f64, 30.0])];
        els.extend(more);
        els.push(("span", path, [10.0, 40.0, 20.0, 10.0]));
        let run = format!("{path}/#0");
        Shot {
            img: page(w, &[([0, 0, w, 30], fill), ([10, 40, 20, 10], badge)]),
            rec: Some(rec(
                &els,
                &[
                    ("0/0/#0", "Title", &[[4.0, 4.0, 30.0, 10.0]]),
                    (run.as_str(), "New", &[[12.0, 42.0, 16.0, 6.0]]),
                ],
            )),
        }
    };
    let at = |w, b, x| {
        member(
            w,
            &shot(w, BLUE, RED, x),
            &shot(w, DARK_BLUE, b, x),
            Some("e1"),
        )
    };
    let v = verdict(&[
        at(390, RED, false),
        at(768, GREEN, true),
        at(1280, RED, false),
    ]);
    assert_eq!(v.verdict, Call::Different, "{}", v.say);
    assert_eq!(v.open_on.as_deref(), Some("768"));
    assert!(v.say.contains("changed only here"), "{}", v.say);
}

/// Delta review 2, finding 1: a textless span A at `0/1` turns red→green at 390 and 1280; at 768 a
/// sibling X of the same tag is rendered first (taking `0/1`, box `x`) and turns red→green, while A
/// (now `0/2`) stays red. The truth is "different"; matching by path would say "same".
fn shifted_sibling(x: [usize; 4]) -> Verdict {
    let xb = [x[0] as f64, x[1] as f64, x[2] as f64, x[3] as f64];
    let shot = |w: usize, fill, a, xc: Option<[u8; 3]>| {
        let mut fills = vec![([0, 0, w, 30], fill), ([10, 40, 20, 10], a)];
        let mut more: Vec<(&str, &str, TextBox)> = Vec::new();
        if let Some(c) = xc {
            fills.push((x, c));
            more.push(("span", "0/1", xb));
            more.push(("span", "0/2", [10.0, 40.0, 20.0, 10.0]));
        } else {
            more.push(("span", "0/1", [10.0, 40.0, 20.0, 10.0]));
        }
        Shot {
            img: page(w, &fills),
            rec: Some(header_rec(w, &more, &[])),
        }
    };
    let narrow = |w| {
        let (b, c) = (shot(w, BLUE, RED, None), shot(w, DARK_BLUE, GREEN, None));
        member(w, &b, &c, Some("e1"))
    };
    let (b, c) = (
        shot(768, BLUE, RED, Some(RED)),
        shot(768, DARK_BLUE, RED, Some(GREEN)),
    );
    verdict(&[narrow(390), member(768, &b, &c, Some("e1")), narrow(1280)])
}

#[test]
fn a_sibling_taking_a_textless_elements_path_makes_it_unsure() {
    for x in [[300, 40, 20, 10], [300, 40, 40, 12]] {
        let v = shifted_sibling(x);
        assert_eq!(v.verdict, Call::Unsure, "{}", v.say);
        let why = v.unsure.unwrap();
        assert!(why.contains("span is not matched unambiguously"), "{why}");
        assert!(why.contains("no key or text to match it by"), "{why}");
        assert!(v.members.0.iter().all(|(_, m)| m.not_here.is_empty()));
    }
}

/// Delta review 2, finding 2: as above, but A holds the text "New" (its run unchanged; only the
/// badge around it recolours) and X has none. A is found by its text at 768, unchanged there.
#[test]
fn a_textless_sibling_at_a_text_elements_old_path_is_not_matched_to_it() {
    let shot = |w: usize, fill, a, x: Option<[u8; 3]>| {
        let mut fills = vec![([0, 0, w, 30], fill), ([10, 40, 20, 10], a)];
        fills.push(([14, 43, 12, 4], [255, 255, 255]));
        let mut more: Vec<(&str, &str, TextBox)> = Vec::new();
        let path = if let Some(xc) = x {
            fills.push(([300, 40, 20, 10], xc));
            more.push(("span", "0/1", [300.0, 40.0, 20.0, 10.0]));
            more.push(("span", "0/2", [10.0, 40.0, 20.0, 10.0]));
            "0/2/#0"
        } else {
            more.push(("span", "0/1", [10.0, 40.0, 20.0, 10.0]));
            "0/1/#0"
        };
        Shot {
            img: page(w, &fills),
            rec: Some(header_rec(
                w,
                &more,
                &[(path, "New", &[[14.0, 43.0, 12.0, 4.0]])],
            )),
        }
    };
    let narrow = |w| {
        let (b, c) = (shot(w, BLUE, RED, None), shot(w, DARK_BLUE, GREEN, None));
        member(w, &b, &c, Some("e1"))
    };
    let (b, c) = (
        shot(768, BLUE, RED, Some(RED)),
        shot(768, DARK_BLUE, RED, Some(GREEN)),
    );
    let v = verdict(&[narrow(390), member(768, &b, &c, Some("e1")), narrow(1280)]);
    assert_ne!(v.verdict, Call::Same, "{}", v.say);
    assert!(v.members.0.iter().all(|(_, m)| m.not_here.is_empty()));
}

/// A small deterministic generator (no dependency): a linear congruential one.
struct Lcg(u64);

impl Lcg {
    fn next(&mut self, n: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        ((self.0 >> 33) as usize) % n.max(1)
    }
}

/// Property: sibling order, extra same-tag siblings (textless, or repeating a text) and which
/// badges change are shuffled per width. Whenever the verdict is `same`, the changes really are
/// the same: every width changed the same set of texts and nothing else. And it is not vacuous:
/// some groups are `same`.
#[test]
fn shuffled_siblings_never_give_a_wrong_same() {
    const TEXTS: [&str; 4] = ["Alpha", "Bravo", "Charlie", "Delta"];
    let mut rng = Lcg(7);
    let (mut same, mut runs) = (0, 0);
    for _ in 0..100 {
        // One "truth" most of the time, so `same` is reachable; sometimes each width its own.
        let shared: Vec<bool> = (0..4).map(|_| rng.next(2) == 0).collect();
        let own = rng.next(3) == 0;
        let mut truth: Vec<(Vec<&str>, usize)> = Vec::new();
        // Narrow pages keep it quick; the widths' sizes do not matter to the property.
        let ms: Vec<GroupMember> = [260, 300, 340]
            .iter()
            .map(|&w| {
                let changed: Vec<bool> = if own {
                    (0..4).map(|_| rng.next(2) == 0).collect()
                } else {
                    shared.clone()
                };
                // The siblings: the four texts, maybe a textless one, maybe a repeated text.
                let mut sibs: Vec<(Option<&str>, bool)> = TEXTS
                    .iter()
                    .zip(&changed)
                    .map(|(t, &c)| (Some(*t), c))
                    .collect();
                if rng.next(4) == 0 {
                    sibs.push((None, rng.next(2) == 0));
                }
                if rng.next(6) == 0 {
                    sibs.push((Some(TEXTS[rng.next(4)]), rng.next(2) == 0));
                }
                for i in (1..sibs.len()).rev() {
                    sibs.swap(i, rng.next(i + 1));
                }
                let mut set: Vec<&str> = sibs.iter().filter(|s| s.1).filter_map(|s| s.0).collect();
                set.sort_unstable();
                let textless = sibs.iter().filter(|s| s.1 && s.0.is_none()).count();
                truth.push((set, textless));
                let paths: Vec<String> = (0..sibs.len()).map(|k| format!("0/{}", k + 1)).collect();
                let runs_p: Vec<String> = paths.iter().map(|p| format!("{p}/#0")).collect();
                let boxes: Vec<TextBox> = (0..sibs.len())
                    .map(|k| [10.0 + 40.0 * k as f64, 40.0, 30.0, 10.0])
                    .collect();
                let shot = |after: bool| {
                    let mut fills = vec![([0, 0, w, 30], if after { DARK_BLUE } else { BLUE })];
                    for (k, s) in sibs.iter().enumerate() {
                        let c = if after && s.1 { GREEN } else { RED };
                        fills.push(([10 + 40 * k, 40, 30, 10], c));
                    }
                    let more: Vec<(&str, &str, TextBox)> = paths
                        .iter()
                        .zip(&boxes)
                        .map(|(p, b)| ("span", p.as_str(), *b))
                        .collect();
                    let texts: Vec<(&str, &str, &[TextBox])> = sibs
                        .iter()
                        .zip(&runs_p)
                        .zip(&boxes)
                        .filter_map(|((s, p), b)| {
                            s.0.map(|t| (p.as_str(), t, std::slice::from_ref(b)))
                        })
                        .collect();
                    Shot {
                        img: page(w, &fills),
                        rec: Some(header_rec(w, &more, &texts)),
                    }
                };
                member(w, &shot(false), &shot(true), Some("e1"))
            })
            .collect();
        let v = verdict(&ms);
        runs += 1;
        if v.verdict == Call::Same {
            same += 1;
            assert!(
                truth.iter().all(|t| *t == truth[0]) && truth[0].1 == 0,
                "wrong same: {truth:?}: {}",
                v.say
            );
        }
    }
    assert!(same > 0 && same < runs, "{same} of {runs} same");
}

/// An element and a run (`tag`, `path`, `box`, text), as a test page draws them.
type Labelled<'a> = (&'a str, &'a str, [usize; 4], &'a str);

/// A page with the header recoloured (`after`), and labelled elements, each red, or green when
/// `after` and it changes: (element, changes).
fn labelled(w: usize, after: bool, items: &[(Labelled, bool)]) -> Shot {
    let mut fills = vec![([0, 0, w, 30], if after { DARK_BLUE } else { BLUE })];
    let mut els: Vec<(&str, &str, TextBox)> = Vec::new();
    let paths: Vec<String> = items
        .iter()
        .map(|((_, p, ..), _)| format!("{p}/#0"))
        .collect();
    let mut runs: Vec<(&str, &str, Vec<TextBox>)> = Vec::new();
    for (((tag, path, b, text), changes), rp) in items.iter().zip(&paths) {
        fills.push((*b, if after && *changes { GREEN } else { RED }));
        let f = b.map(|v| v as f64);
        els.push((tag, path, f));
        runs.push((
            rp,
            text,
            vec![[f[0] + 2.0, f[1] + 2.0, f[2] - 10.0, f[3] - 4.0]],
        ));
    }
    let runs: Vec<(&str, &str, &[TextBox])> = runs
        .iter()
        .map(|(p, s, b)| (*p, *s, b.as_slice()))
        .collect();
    Shot {
        img: page(w, &fills),
        rec: Some(header_rec(w, &els, &runs)),
    }
}

fn labelled_member(w: usize, items: &[(Labelled, bool)]) -> GroupMember {
    member(
        w,
        &labelled(w, false, items),
        &labelled(w, true, items),
        Some("e1"),
    )
}

/// Delta review 3, finding 1: a responsive label. Button X reads "Save" at 390 and recolours; at
/// 768 and 1280 X reads "Save changes" and is unchanged, and another button Y, drawn only there,
/// reads "Save" and recolours. Y has X's text, not X's place: never `same`.
#[test]
fn a_label_that_moves_to_another_element_is_not_matched() {
    let x = ("button", "0/1", [10, 40, 40, 12], "Save");
    let narrow = labelled_member(390, &[(x, true)]);
    let wide = |w| {
        let x = ("button", "0/1", [10, 40, 80, 12], "Save changes");
        let y = ("button", "0/2", [200, 40, 40, 12], "Save");
        labelled_member(w, &[(x, false), (y, true)])
    };
    let v = verdict(&[narrow, wide(768), wide(1280)]);
    assert_eq!(v.verdict, Call::Unsure, "{}", v.say);
    assert!(v.unsure.unwrap().contains("its place holds other text"));
}

/// Delta review 3, finding 2: a run is matched by its tag (the element holding it) and its text.
/// At 390 a run "Save" in an aside recolours; at 768 and 1280 there is no aside, and a run "Save"
/// in a button is drawn unchanged (no button at 390). Each is not drawn where the other is: the
/// header's change is the same everywhere.
#[test]
fn runs_with_the_same_text_in_other_elements_are_not_matched() {
    let narrow = labelled_member(390, &[(("aside", "0/1", [10, 40, 40, 12], "Save"), true)]);
    let wide = |w| labelled_member(w, &[(("button", "0/1", [200, 40, 40, 12], "Save"), false)]);
    let v = verdict(&[narrow, wide(768), wide(1280)]);
    assert_eq!(v.verdict, Call::Same, "{}", v.say);
    assert_eq!(v.members.0[1].1.not_here, ["\"Save\"", "aside \"Save\""]);
}
