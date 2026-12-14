//! The verdict on synthetic width groups: the same recolour at three widths, one width reflowed,
//! a width that passed, an element one width does not draw, and the cases it is unsure of.

use super::super::{describe, Member, Params};
use super::*;
use crate::text::{Record, TextBox};
use serde_json::{json, Value};

pub(super) const H: usize = 60;
pub(super) const BLUE: [u8; 3] = [0x3B, 0x82, 0xF6];
pub(super) const DARK_BLUE: [u8; 3] = [0x25, 0x63, 0xEB];
const WIDTHS: [usize; 3] = [390, 768, 1280];

/// A `w`-wide white page with the rectangles `[x, y, w, h]` filled.
pub(super) fn page(w: usize, fills: &[([usize; 4], [u8; 3])]) -> Vec<u8> {
    let mut d = vec![255u8; w * H * 4];
    for &([x, y, fw, fh], c) in fills {
        for yy in y..y + fh {
            for xx in x..x + fw {
                let i = (yy * w + xx) * 4;
                d[i..i + 3].copy_from_slice(&c);
            }
        }
    }
    d
}

/// A text record: elements `(tag, path, box)` and runs `(path, string, boxes)`.
pub(super) fn rec(els: &[(&str, &str, TextBox)], runs: &[(&str, &str, &[TextBox])]) -> Record {
    let els: Vec<Value> = els
        .iter()
        .map(|(t, p, b)| json!({ "path": p, "tag": t, "box": b }))
        .collect();
    let runs: Vec<Value> = runs
        .iter()
        .map(|(p, s, b)| json!({ "path": p, "s": s, "st": 0, "boxes": b }))
        .collect();
    let v = json!({ "v": 1, "styles": [], "runs": runs, "elements": els, "truncated": false });
    Record::parse(v.to_string().as_bytes()).unwrap()
}

/// A button with the label "Save changes" on one line.
fn button() -> Record {
    rec(
        &[("button", "0/1", [20.0, 10.0, 100.0, 20.0])],
        &[("0/1/#0", "Save changes", &[[30.0, 15.0, 80.0, 10.0]])],
    )
}

/// The same button after its label wrapped onto two lines (and the button grew to hold them).
fn wrapped() -> Record {
    rec(
        &[("button", "0/1", [20.0, 10.0, 100.0, 32.0])],
        &[(
            "0/1/#0",
            "Save changes",
            &[[30.0, 15.0, 40.0, 10.0], [30.0, 27.0, 50.0, 10.0]],
        )],
    )
}

pub(super) struct Shot {
    pub(super) img: Vec<u8>,
    pub(super) rec: Option<Record>,
}

/// A member: `base` → `cur` at width `w`, described, in environment `env`.
pub(super) fn member(w: usize, base: &Shot, cur: &Shot, env: Option<&str>) -> GroupMember {
    let m = Member {
        base: (&base.img, w, H),
        cur: (&cur.img, w, H),
        base_record: base.rec.as_ref(),
        cur_record: cur.rec.as_ref(),
        masks: &[],
    };
    GroupMember {
        label: w.to_string(),
        state: State::Changed(Box::new(describe(&m, &Params::default()))),
        env: env.map(String::from),
        note: None,
    }
}

fn blue(w: usize, rec: Option<Record>) -> Shot {
    Shot {
        img: page(w, &[([20, 10, 100, 20], BLUE)]),
        rec,
    }
}

fn dark(w: usize, rec: Option<Record>) -> Shot {
    Shot {
        img: page(w, &[([20, 10, 100, 20], DARK_BLUE)]),
        rec,
    }
}

/// The button recoloured at every width, with its records.
fn recoloured(w: usize) -> GroupMember {
    member(
        w,
        &blue(w, Some(button())),
        &dark(w, Some(button())),
        Some("e1"),
    )
}

#[test]
fn the_same_token_swap_at_three_widths_is_the_same_change() {
    let v = verdict(&WIDTHS.map(recoloured));
    assert_eq!((v.verdict, v.confidence), (Call::Same, Confidence::High));
    assert_eq!(v.open_on, None);
    assert_eq!(
        v.say,
        "Same change at 390, 768 and 1280: #3B82F6→#2563EB on button \"Save changes\""
    );
    let c = v.common.unwrap();
    assert_eq!(c.kind, Kind::Colour);
    assert_eq!(
        (c.colours[0].from.as_str(), c.colours[0].to.as_str()),
        ("#3B82F6", "#2563EB")
    );
    assert!(c.text.is_empty());
    assert!(v.members.0.iter().all(|(_, m)| m.differs.is_empty()));
}

#[test]
fn one_width_reflowed_is_different_at_that_width() {
    let w = 390;
    let cur = Shot {
        img: page(w, &[([20, 10, 100, 32], DARK_BLUE)]),
        rec: Some(wrapped()),
    };
    let reflowed = member(w, &blue(w, Some(button())), &cur, Some("e1"));
    let v = verdict(&[reflowed, recoloured(768), recoloured(1280)]);
    assert_eq!(
        (v.verdict, v.confidence),
        (Call::Different, Confidence::High)
    );
    assert_eq!(v.open_on.as_deref(), Some("390"));
    let m = &v.members.0;
    assert_eq!(
        m[0].1.reflow,
        vec![Reflow {
            s: "Save changes".into(),
            lines_before: 1,
            lines_after: 2
        }]
    );
    assert!(
        m[0].1.differs.contains(&Differ::Reflow),
        "{:?}",
        m[0].1.differs
    );
    assert!(m[0].1.differs.contains(&Differ::Kind));
    assert!(m[1].1.differs.is_empty() && m[2].1.differs.is_empty());
    assert!(v.say.starts_with("Different at 390: "), "{}", v.say);
    assert!(
        v.say.contains("\"Save changes\" wraps to 2 lines"),
        "{}",
        v.say
    );
    assert_eq!(v.common, None);
}

#[test]
fn a_width_that_passed_makes_it_different() {
    let mut ms = WIDTHS.map(recoloured);
    ms[1].state = State::Unchanged;
    let v = verdict(&ms);
    assert_eq!(v.verdict, Call::Different);
    assert_eq!(v.open_on.as_deref(), Some("390"));
    assert_eq!(v.say, "Changed at 390 and 1280 only; 768 unchanged");
    assert_eq!(v.members.0[1].1.differs, vec![Differ::Unchanged]);
}

#[test]
fn without_text_records_it_is_unsure_and_says_why() {
    let ms = WIDTHS.map(|w| member(w, &blue(w, None), &dark(w, None), Some("e1")));
    let v = verdict(&ms);
    assert_eq!((v.verdict, v.confidence), (Call::Unsure, Confidence::Low));
    assert_eq!(v.open_on, None);
    let why = v.unsure.unwrap();
    assert!(
        why.starts_with("no text record at 390, 768 and 1280"),
        "{why}"
    );
    assert!(v.say.starts_with("Unsure: "));
}

#[test]
fn one_miss_lowers_the_confidence_to_medium() {
    let mut ms = WIDTHS.map(recoloured);
    ms[2].env = None;
    let v = verdict(&ms);
    assert_eq!((v.verdict, v.confidence), (Call::Same, Confidence::Medium));
    ms[1].env = Some("e2".into());
    ms[2].env = Some("e1".into());
    let v = verdict(&ms);
    assert_eq!(v.confidence, Confidence::Medium);
}

#[test]
fn a_member_that_cannot_be_described_is_unsure() {
    let mut ms = WIDTHS.map(recoloured);
    ms[1].state = State::Missing("no baseline image".into());
    let v = verdict(&ms);
    assert_eq!(v.verdict, Call::Unsure);
    assert_eq!(
        v.unsure.as_deref(),
        Some("nothing to compare at 768: no baseline image")
    );
}

#[test]
fn other_colours_at_one_width_are_different() {
    let w = 1280;
    let red = Shot {
        img: page(w, &[([20, 10, 100, 20], [220, 30, 30])]),
        rec: Some(button()),
    };
    let ms = [
        recoloured(390),
        recoloured(768),
        member(w, &blue(w, Some(button())), &red, Some("e1")),
    ];
    let v = verdict(&ms);
    assert_eq!(v.verdict, Call::Different);
    assert_eq!(v.open_on.as_deref(), Some("1280"));
    assert_eq!(
        v.members.0[2].1.differs,
        vec![Differ::Colours, Differ::Elements]
    );
    assert!(
        v.say.contains("other colours (#3B82F6→#DC1E1E)"),
        "{}",
        v.say
    );
}

#[test]
fn an_element_one_width_does_not_draw_is_neutral() {
    // At 768 and 1280 a sidebar is recoloured too; at 390 there is no sidebar.
    let side = |w: usize, c| Shot {
        img: page(w, &[([20, 10, 100, 20], c), ([200, 10, 60, 40], c)]),
        rec: Some(rec(
            &[
                ("button", "0/1", [20.0, 10.0, 100.0, 20.0]),
                ("aside", "0/2", [200.0, 10.0, 60.0, 40.0]),
            ],
            &[
                ("0/1/#0", "Save changes", &[[30.0, 15.0, 80.0, 10.0]]),
                ("0/2/#0", "Menu", &[[210.0, 20.0, 30.0, 10.0]]),
            ],
        )),
    };
    let wide = |w| member(w, &side(w, BLUE), &side(w, DARK_BLUE), Some("e1"));
    let v = verdict(&[recoloured(390), wide(768), wide(1280)]);
    assert_eq!(v.verdict, Call::Same, "{}", v.say);
    assert_eq!(v.members.0[0].1.not_here, ["aside \"Menu\"", "\"Menu\""]);
}

/// The sidebar record and picture: the button in `button`'s colour, the sidebar in `aside`'s.
fn with_aside(w: usize, button: [u8; 3], aside: [u8; 3]) -> Shot {
    Shot {
        img: page(
            w,
            &[([20, 10, 100, 20], button), ([200, 10, 60, 40], aside)],
        ),
        rec: Some(rec(
            &[
                ("button", "0/1", [20.0, 10.0, 100.0, 20.0]),
                ("aside", "0/2", [200.0, 10.0, 60.0, 40.0]),
            ],
            &[
                ("0/1/#0", "Save changes", &[[30.0, 15.0, 80.0, 10.0]]),
                ("0/2/#0", "Menu", &[[210.0, 20.0, 30.0, 10.0]]),
            ],
        )),
    }
}

/// Review finding 1: agreement is not transitive. 390 draws no sidebar (neutral to both others),
/// 768 recolours it, 1280 leaves it as it was: 768 and 1280 differ, so the group is not the same.
#[test]
fn members_that_each_agree_with_the_first_but_not_with_each_other_are_different() {
    let at = |w, after| {
        member(
            w,
            &with_aside(w, BLUE, BLUE),
            &with_aside(w, DARK_BLUE, after),
            Some("e1"),
        )
    };
    let v = verdict(&[recoloured(390), at(768, DARK_BLUE), at(1280, BLUE)]);
    assert_eq!(v.verdict, Call::Different, "{}", v.say);
    assert_eq!(v.open_on.as_deref(), Some("1280"));
    assert!(v.members.0[2].1.differs.contains(&Differ::Elements));
    assert!(v.say.contains("aside \"Menu\" unchanged"), "{}", v.say);
}

/// Review finding 2: a small change at one width is evidence even when a large change elsewhere
/// is the same at every width. A full-width header recolours at every width; at 768 only, a 20×10
/// badge turns from red to green (under 1% of that width's changed pixels).
#[test]
fn a_small_change_at_one_width_is_not_hidden_by_a_large_one() {
    const RED: [u8; 3] = [220, 38, 38];
    const GREEN: [u8; 3] = [22, 163, 74];
    let shot = |w: usize, header, badge| Shot {
        img: page(w, &[([0, 0, w, 30], header), ([10, 40, 20, 10], badge)]),
        rec: Some(header_rec(
            w,
            &[("span", "0/1", [10.0, 40.0, 20.0, 10.0])],
            &[("0/1/#0", "New", &[[12.0, 42.0, 16.0, 6.0]])],
        )),
    };
    let at = |w, badge| {
        member(
            w,
            &shot(w, BLUE, RED),
            &shot(w, DARK_BLUE, badge),
            Some("e1"),
        )
    };
    let v = verdict(&[at(390, RED), at(768, GREEN), at(1280, RED)]);
    assert_eq!(v.verdict, Call::Different, "{}", v.say);
    assert_eq!(v.open_on.as_deref(), Some("768"));
    assert_eq!(v.members.0[1].1.differs, vec![Differ::Elements]);
    assert_eq!(v.say, "Different at 768: span \"New\" changed only here");
}

/// Review finding 3: when the other member has no swap of its own, the phrase names the swap it
/// lacks, never one both share. 390 recolours the button and turns the sidebar from red to green;
/// 768 recolours only the button.
#[test]
fn the_colours_phrase_names_the_swap_that_is_missing() {
    const RED: [u8; 3] = [220, 38, 38];
    const GREEN: [u8; 3] = [22, 163, 74];
    let ms = [
        member(
            390,
            &with_aside(390, BLUE, RED),
            &with_aside(390, DARK_BLUE, GREEN),
            Some("e1"),
        ),
        member(
            768,
            &with_aside(768, BLUE, RED),
            &with_aside(768, DARK_BLUE, RED),
            Some("e1"),
        ),
    ];
    let v = verdict(&ms);
    assert_eq!(v.verdict, Call::Different, "{}", v.say);
    assert!(
        v.say
            .starts_with("Different at 768: no #DC2626→#16A34A here"),
        "{}",
        v.say
    );
    assert!(!v.say.contains("#3B82F6"), "{}", v.say);
}

#[test]
fn the_same_copy_change_everywhere_is_the_same_and_said() {
    let save = |s: &'static str| {
        rec(
            &[("button", "0/1", [20.0, 10.0, 100.0, 20.0])],
            &[("0/1/#0", s, &[[30.0, 15.0, 80.0, 10.0]])],
        )
    };
    let ms = WIDTHS.map(|w| {
        let cur = Shot {
            img: page(
                w,
                &[([20, 10, 100, 20], BLUE), ([40, 15, 20, 10], DARK_BLUE)],
            ),
            rec: Some(save("Store changes")),
        };
        member(w, &blue(w, Some(save("Save changes"))), &cur, Some("e1"))
    });
    let v = verdict(&ms);
    assert_eq!(v.verdict, Call::Same, "{}", v.say);
    assert_eq!(
        v.say,
        "Same change at 390, 768 and 1280: \"Save changes\" → \"Store changes\""
    );
}

#[test]
fn the_verdict_serializes_its_members_in_order() {
    let mut ms = WIDTHS.map(recoloured);
    ms[1].state = State::Unchanged;
    let v = serde_json::to_string(&verdict(&ms)).unwrap();
    let (a, b, c) = (
        v.find("\"390\"").unwrap(),
        v.find("\"768\"").unwrap(),
        v.find("\"1280\"").unwrap(),
    );
    assert!(a < b && b < c, "{v}");
    let v: Value = serde_json::from_str(&v).unwrap();
    assert_eq!(v["v"], 1);
    assert_eq!(v["verdict"], "different");
    assert_eq!(v["openOn"], "390");
    assert_eq!(v["members"]["768"]["state"], "unchanged");
    assert_eq!(v["members"]["390"]["kind"], "colour");
    assert_eq!(v["members"]["390"]["unattributed"], 0.0);
    assert_eq!(v["common"], Value::Null);
}

#[test]
fn nothing_changed_is_said_so() {
    let mut ms = WIDTHS.map(recoloured);
    for m in &mut ms {
        m.state = State::Unchanged;
    }
    let v = verdict(&ms);
    assert_eq!(
        (v.verdict, v.say.as_str()),
        (Call::Same, "Unchanged at 390, 768 and 1280")
    );
}

/// A full-width header titled "Title", and more elements and runs.
pub(super) fn header_rec(
    w: usize,
    more: &[(&str, &str, TextBox)],
    runs: &[(&str, &str, &[TextBox])],
) -> Record {
    let mut els = vec![("header", "0/0", [0.0, 0.0, w as f64, 30.0])];
    els.extend_from_slice(more);
    let mut all: Vec<(&str, &str, &[TextBox])> =
        vec![("0/0/#0", "Title", &[[4.0, 4.0, 30.0, 10.0]])];
    all.extend_from_slice(runs);
    rec(&els, &all)
}
