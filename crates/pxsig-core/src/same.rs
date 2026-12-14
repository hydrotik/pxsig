//! "Same change?": a width-independent description of one member's change, so the changes of a
//! group's members (a story's widths; later its themes or states) can be compared without AI.
//! [`describe`] describes one member; [`verdict`] compares a group's descriptions.
//!
//! The steps for one member (a baseline image and record, a render and its record, the masks):
//! 1. **changed pixels**: [`pixel_diff`] with the gate's tolerance, masked rectangles left out.
//!    When the sizes differ, the top-left region both cover is compared and the size change
//!    recorded.
//! 2. **colour swaps** (`colour`): the changed pixels that are flat in both images, grouped into
//!    old→new clusters by CIEDE2000, each with its share.
//! 3. **elements** (`elements`): each changed pixel goes to the innermost recorded box holding it
//!    (painted elements and text line boxes), and each element says how its geometry changed.
//! 4. **text** (`words`): the text changes that do not depend on the width, and reflow.
//! 5. **kind**: `colour` when no element's geometry changed, the size did not change and the ink
//!    test ([`crate::shape`]) says colour; `shape` otherwise.
//!
//! Step 6, comparing the members, is `verdict`. It informs and never decides: nothing here is read
//! by the gate, an approval or an exit code.

use std::borrow::Cow;
use std::collections::BTreeSet;

use serde::Serialize;

use crate::color::{top_left, Rgba};
use crate::pixeldiff::pixel_diff;
use crate::shape::{self, Ink};
use crate::text::{Pixels, Record, Tolerances};

mod agree;
mod colour;
mod elements;
mod say;
mod verdict;
mod words;

pub use agree::{Differ, MATCH_SHARE, MIN_ELEMENT_SHARE, MIN_JACCARD};
pub use colour::{Swap, CLUSTER_DELTA_E, MAX_SWAPS, MIN_LISTED_SHARE};
pub use elements::{ElementChange, Geometry, Of};
pub use shape::Kind;
pub use verdict::{
    verdict, Call, Common, Confidence, ElementOut, GroupMember, MemberOut, Members, State, SwapOut,
    Verdict, HIGH_UNATTRIBUTED, MEDIUM_UNATTRIBUTED, MIN_COVERAGE,
};
pub use words::{Reflow, TextChange, Words};

/// A mask's box, `[x0, y0, x1, y1]`: x0 and y0 inside, x1 and y1 outside, in whole pixels, as the
/// baseline header keeps them. A caller reading `<id>.masks.json` rounds and clips its `rects`
/// first (pxsig-cli's `batch/masks.rs`, `clip`).
pub type MaskRect = [u32; 4];

/// One member of a group: the baseline and the render, their text records when text capture was
/// on, and the masks of both sides.
#[derive(Debug, Clone, Copy)]
pub struct Member<'a> {
    pub base: Rgba<'a>,
    pub cur: Rgba<'a>,
    pub base_record: Option<&'a Record>,
    pub cur_record: Option<&'a Record>,
    pub masks: &'a [MaskRect],
}

/// The settings a description uses: the gate's pixel tolerance, and the text `movePx`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Params {
    /// A channel difference above this is a changed pixel (as `pixel_diff`).
    pub tolerance: u8,
    /// How far a box may move or resize and still be in place.
    pub move_px: f64,
}

impl Default for Params {
    fn default() -> Self {
        Self {
            tolerance: 0,
            move_px: crate::text::Tolerances::default().move_px,
        }
    }
}

/// The render's size minus the baseline's.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct SizeChange {
    pub dw: i64,
    pub dh: i64,
}

/// Which text records the description had.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct Records {
    pub base: bool,
    pub cur: bool,
    /// Either record hit the capture's cap.
    pub truncated: bool,
}

/// One member's change, described.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Description {
    /// The compared region: both images' size, or the top-left region both cover.
    pub width: usize,
    pub height: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size_changed: Option<SizeChange>,
    /// Changed pixels outside the masks.
    pub changed_px: usize,
    /// Changed pixels the masks left out.
    pub masked_px: usize,
    /// Of `changed_px`, those flat in both images (the colour swaps' denominator).
    pub flat_px: usize,
    /// The largest clusters (at most [`MAX_SWAPS`], each at least [`MIN_LISTED_SHARE`]), largest
    /// first.
    pub colours: Vec<Swap>,
    /// The share of the flat changed pixels in clusters not listed.
    pub other_share: f64,
    /// The share in listed clusters.
    pub colour_coverage: f64,
    /// The elements and text runs that changed, most changed pixels first.
    pub elements: Vec<ElementChange>,
    /// Changed pixels in no recorded box.
    pub unattributed_px: usize,
    pub records: Records,
    /// The ink test over the whole images.
    pub ink: Ink,
    /// The text changes and reflow, when both records were there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<Words>,
    /// Colour or shape (step 5).
    pub kind: Kind,
    /// Every item either record draws, by id and by a run's string: an element changed at another
    /// member but not listed here is unchanged here when it is present, absent otherwise.
    #[serde(skip)]
    pub present: BTreeSet<String>,
}

/// Describe one member's change.
pub fn describe(m: &Member<'_>, p: &Params) -> Description {
    let ((bd, bw, bh), (cd, cw, ch)) = (m.base, m.cur);
    let (w, h) = (bw.min(cw), bh.min(ch));
    let size_changed = ((bw, bh) != (cw, ch)).then(|| SizeChange {
        dw: cw as i64 - bw as i64,
        dh: ch as i64 - bh as i64,
    });
    let (a, b): (Cow<[u8]>, Cow<[u8]>) = if size_changed.is_some() {
        (top_left(bd, bw, w, h).into(), top_left(cd, cw, w, h).into())
    } else {
        (bd.into(), cd.into())
    };
    let mut mask = pixel_diff(&a, w, h, &b, w, h, p.tolerance).mask;
    let masked_px = clear_masks(&mut mask, w, h, m.masks);
    let changed_px = mask.iter().filter(|&&v| v != 0).count();
    let sw = colour::swaps(&mask, (&a, w, h), (&b, w, h));
    let att = elements::attribute(&mask, w, h, m.base_record, m.cur_record, &sw, p.move_px);
    let t = Tolerances {
        move_px: p.move_px,
        ..Tolerances::default()
    };
    let px = Pixels::Mask {
        w,
        h,
        m: &mask,
        base: (bw, bh),
        cur: (cw, ch),
    };
    let text = m
        .base_record
        .zip(m.cur_record)
        .map(|(ra, rb)| words::words(ra, rb, px, &t));
    let ink = shape::classify(m.base, m.cur);
    let moved = att.elements.iter().any(|e| e.geometry != Geometry::Same);
    let kind = if moved || size_changed.is_some() || ink.kind == Kind::Shape {
        Kind::Shape
    } else {
        Kind::Colour
    };
    Description {
        width: w,
        height: h,
        size_changed,
        changed_px,
        masked_px,
        flat_px: sw.flat_px,
        colours: sw.listed,
        other_share: sw.other_share,
        colour_coverage: sw.coverage,
        elements: att.elements,
        unattributed_px: att.unattributed_px,
        records: Records {
            base: m.base_record.is_some(),
            cur: m.cur_record.is_some(),
            truncated: m.base_record.is_some_and(|r| r.truncated)
                || m.cur_record.is_some_and(|r| r.truncated),
        },
        ink,
        text,
        kind,
        present: att.present,
    }
}

/// Clear the changed pixels inside the masks; returns how many were cleared.
fn clear_masks(mask: &mut [u8], w: usize, h: usize, rects: &[MaskRect]) -> usize {
    let mut n = 0;
    for r in rects {
        let (x0, x1) = ((r[0] as usize).min(w), (r[2] as usize).min(w));
        for y in (r[1] as usize).min(h)..(r[3] as usize).min(h) {
            for v in mask[y * w + x0..y * w + x1.max(x0)].iter_mut() {
                n += usize::from(*v != 0);
                *v = 0;
            }
        }
    }
    n
}

/// Round to three decimal places, for a share.
fn r3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

#[cfg(test)]
#[path = "same_tests.rs"]
mod tests;
