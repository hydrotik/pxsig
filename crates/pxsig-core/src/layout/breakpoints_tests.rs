//! Matching a sweep's breakpoints against a stored set.

use super::*;

fn bp(lo: u32, hi: u32, what: &[&str]) -> Breakpoint {
    Breakpoint {
        lo,
        hi,
        what: what.iter().map(|w| (*w).to_string()).collect(),
        from: String::new(),
        to: String::new(),
    }
}

const NAV: &[&str] = &[
    "hidden: svg",
    "shown: \"Home\", \"About\", \"Blog\" and 2 more",
];
const BAR: &[&str] = &["the group of button \"Save\": below → beside"];

#[test]
fn the_same_change_within_precision_matches() {
    let f = match_breakpoints(&[bp(760, 768, NAV)], &[bp(765, 766, NAV)], 8);
    assert_eq!(
        f,
        vec![Finding::Matched {
            stored: 0,
            found: 0
        }]
    );
    assert!(!f[0].is_finding());
}

#[test]
fn what_is_compared_as_a_set() {
    let mut reordered = NAV.to_vec();
    reordered.reverse();
    let f = match_breakpoints(&[bp(767, 768, NAV)], &[bp(767, 768, &reordered)], 8);
    assert_eq!(
        f,
        vec![Finding::Matched {
            stored: 0,
            found: 0
        }]
    );
}

#[test]
fn precision_is_the_largest_gap_that_still_matches() {
    // Gap between 760..=768 and 776..=777 is 8: a match at precision 8, a move at 7.
    let (s, f) = ([bp(760, 768, NAV)], [bp(776, 777, NAV)]);
    assert_eq!(
        match_breakpoints(&s, &f, 8),
        vec![Finding::Matched {
            stored: 0,
            found: 0
        }]
    );
    let moved = match_breakpoints(&s, &f, 7);
    assert!(matches!(
        moved[0],
        Finding::Moved {
            from: 768,
            to: 777,
            ..
        }
    ));
}

#[test]
fn the_same_change_further_away_moved() {
    let f = match_breakpoints(&[bp(767, 768, NAV)], &[bp(699, 700, NAV)], 8);
    let Finding::Moved { say, from, to, .. } = &f[0] else {
        panic!("{f:?}")
    };
    assert_eq!((*from, *to), (768, 700));
    assert_eq!(say, &format!("{} moved 768 → 700", NAV.join("; ")));
    assert!(f[0].is_finding());
}

#[test]
fn a_different_change_at_the_same_place_changed() {
    let f = match_breakpoints(&[bp(767, 768, NAV)], &[bp(766, 768, BAR)], 8);
    assert_eq!(f.len(), 1);
    let Finding::Changed {
        added,
        removed,
        say,
        ..
    } = &f[0]
    else {
        panic!("{f:?}")
    };
    assert_eq!(added, &vec![BAR[0].to_string()]);
    assert_eq!(removed.len(), 2);
    assert!(say.starts_with("at 766–768: "));
}

#[test]
fn leftovers_are_new_and_gone() {
    let f = match_breakpoints(&[bp(400, 408, BAR)], &[bp(1000, 1001, NAV)], 8);
    assert_eq!(
        f,
        vec![
            Finding::New {
                found: 0,
                say: format!("new at 1001: {}", NAV.join("; "))
            },
            Finding::Gone {
                stored: 0,
                say: format!("gone from 400–408: {}", BAR[0])
            },
        ]
    );
}

#[test]
fn each_breakpoint_pairs_once_with_the_nearest() {
    // Two stored nav changes, one found near the second: it matches that one; the first is gone.
    let stored = [bp(500, 501, NAV), bp(767, 768, NAV)];
    let f = match_breakpoints(&stored, &[bp(770, 771, NAV)], 8);
    assert_eq!(
        f[0],
        Finding::Matched {
            stored: 1,
            found: 0
        }
    );
    assert!(matches!(f[1], Finding::Gone { stored: 0, .. }));
    // A match is preferred over a nearer move: the found one 3 px from stored 1 matches it.
    let f = match_breakpoints(&stored, &[bp(503, 504, NAV), bp(760, 761, NAV)], 8);
    assert_eq!(
        f,
        vec![
            Finding::Matched {
                stored: 0,
                found: 0
            },
            Finding::Matched {
                stored: 1,
                found: 1
            }
        ]
    );
}

#[test]
fn nothing_stored_or_nothing_found() {
    assert!(match_breakpoints(&[], &[], 8).is_empty());
    assert!(matches!(
        match_breakpoints(&[], &[bp(1, 2, NAV)], 8)[0],
        Finding::New { .. }
    ));
    assert!(matches!(
        match_breakpoints(&[bp(1, 2, NAV)], &[], 8)[0],
        Finding::Gone { .. }
    ));
}

#[test]
fn breakpoints_and_findings_serialise() {
    let b: Breakpoint =
        serde_json::from_str(r#"{"lo":767,"hi":768,"what":["a"],"from":"ab","to":"cd"}"#).unwrap();
    assert_eq!((b.lo, b.hi, b.from.as_str()), (767, 768, "ab"));
    let b: Breakpoint = serde_json::from_str(r#"{"lo":1,"hi":2,"what":[]}"#).unwrap();
    assert!(b.from.is_empty());
    let f = match_breakpoints(&[bp(767, 768, NAV)], &[bp(699, 700, NAV)], 8);
    let v = serde_json::to_value(&f[0]).unwrap();
    assert_eq!(v["kind"], "moved");
    assert_eq!(v["to"], 700);
}

#[test]
fn what_is_compared_as_a_multiset() {
    // Two groups making the same change are not one group making it.
    let twice = ["div: beside → below", "div: beside → below"];
    let f = match_breakpoints(&[bp(767, 768, &twice)], &[bp(767, 768, &twice[..1])], 8);
    let Finding::Changed { added, removed, .. } = &f[0] else {
        panic!("{f:?}")
    };
    assert!(added.is_empty());
    assert_eq!(removed, &vec![twice[0].to_string()]);
}
