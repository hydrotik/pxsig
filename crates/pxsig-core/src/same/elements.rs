//! Element attribution: which recorded elements and text runs the changed pixels belong to, and
//! how each one's geometry changed.
//!
//! The candidate boxes are the render's painted element boxes and text line boxes, and the
//! baseline's for content that was removed, moved or resized (so the place it left is its own too).
//! Each changed pixel goes to the innermost (smallest-area) box holding it; a pixel in no box is
//! unattributed. Identity across the baseline and the render: a run's `key` (a `data-testid` or a
//! stable id), else the tag and path (a run: its path), else, for a run, its string.
//!
//! Each element also carries what the comparison across members needs: its tag, a name that does
//! not depend on its place in the tree (a run's key; else the tag and its text, or a run's
//! string), its box (the baseline's, else the render's) and its colour parts (every cluster its
//! flat changed pixels are in, listed or not).

use std::collections::{BTreeMap, HashMap};

use serde::Serialize;

use super::colour::{Swaps, MAX_SWAPS};
use crate::text::{Record, TextBox};

/// The longest text in a label, in characters (quotes not counted).
const LABEL_CHARS: usize = 24;

/// How an element's box changed. A move or resize within `move_px` is `Same`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Geometry {
    Same,
    Moved { dx: f64, dy: f64 },
    Resized { dw: f64, dh: f64 },
    Added,
    Removed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Of {
    Element,
    Text,
}

/// One element or text run that changed.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ElementChange {
    /// Its identity: a run's key, else `tag path` (an element) or its path (a run).
    pub id: String,
    pub of: Of,
    /// A run's string, for matching by string when its path differs.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub s: Option<String>,
    /// The key, else the tag and the first text run inside it (`button "Save"`), else the tag.
    pub label: String,
    /// Changed pixels attributed to it.
    pub px: usize,
    /// The index in `colours` of the cluster most of its flat changed pixels are in.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub colour: Option<usize>,
    pub geometry: Geometry,
    /// Its tag (for a run, `#text<tag>` with the tag of the nearest recorded element holding it,
    /// else `#text`).
    #[serde(skip)]
    pub tag: String,
    /// Its name, when it has a key or text: the same element at another width has it whatever
    /// its path. An element with neither has no identity across members.
    #[serde(skip)]
    pub name: Option<String>,
    /// Its box: the baseline's, else the render's.
    #[serde(skip)]
    pub bx: Option<TextBox>,
    /// Its flat changed pixels by colour cluster, each cluster's old and new colours.
    #[serde(skip)]
    pub parts: Vec<Part>,
}

/// The flat changed pixels of one element in one colour cluster.
#[derive(Debug, Clone, PartialEq)]
pub struct Part {
    pub from: String,
    pub to: String,
    pub px: usize,
}

/// One item a member's records draw.
#[derive(Debug, Clone, PartialEq)]
pub struct Seen {
    pub id: String,
    pub name: Option<String>,
    pub tag: String,
    /// The baseline's box, else the render's.
    pub bx: Option<TextBox>,
}

/// What a member's records draw, for matching an element changed at another member.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Present {
    /// Every item, by name (items without a name are not listed: they cannot be matched).
    pub named: BTreeMap<String, Vec<Seen>>,
    /// Every item's id (its place, for a `tag path` id) and its name: used only to refuse a match
    /// when the place an element had holds another name here, never to match.
    pub ids: BTreeMap<String, Option<String>>,
    /// Every tag drawn.
    pub tags: std::collections::BTreeSet<String>,
}

pub(crate) struct Attribution {
    pub elements: Vec<ElementChange>,
    pub unattributed_px: usize,
    pub present: Present,
}

/// A name: the tag and the text, whitespace collapsed.
fn name_of(tag: &str, s: &str) -> String {
    format!(
        "{tag}\u{0}{}",
        s.split_whitespace().collect::<Vec<_>>().join(" ")
    )
}

/// The tag a run is known by.
const RUN_TAG: &str = "#text";

/// One thing a record draws, on either side.
struct Item {
    id: String,
    tag: String,
    name: Option<String>,
    of: Of,
    s: Option<String>,
    label: String,
    base: Vec<TextBox>,
    cur: Vec<TextBox>,
}

/// `"text"`, cut to [`LABEL_CHARS`] characters with an ellipsis.
fn quoted(s: &str) -> String {
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if s.chars().count() <= LABEL_CHARS {
        return format!("\"{s}\"");
    }
    let cut: String = s.chars().take(LABEL_CHARS - 1).collect();
    format!("\"{}…\"", cut.trim_end())
}

/// The items of one record, elements first, with their labels.
fn items(r: &Record, base: bool) -> Vec<Item> {
    let side = |b: Vec<TextBox>| if base { (b, vec![]) } else { (vec![], b) };
    let mut out = Vec::new();
    for e in &r.elements {
        let inner = format!("{}/", e.path);
        let text = r
            .runs
            .iter()
            .find(|run| run.path.starts_with(&inner) && !run.s.trim().is_empty());
        let (b, c) = side(vec![e.bx]);
        out.push(Item {
            id: format!("{} {}", e.tag, e.path),
            tag: e.tag.clone(),
            name: text.map(|run| name_of(&e.tag, &run.s)),
            of: Of::Element,
            s: None,
            label: match text {
                Some(run) => format!("{} {}", e.tag, quoted(&run.s)).trim().to_string(),
                None => e.tag.clone(),
            },
            base: b,
            cur: c,
        });
    }
    let tags: HashMap<&str, &str> = r
        .elements
        .iter()
        .map(|e| (e.path.as_str(), e.tag.as_str()))
        .collect();
    for run in &r.runs {
        let (b, c) = side(run.boxes.clone());
        // A run's tag names the nearest recorded element holding it: `#text<aside>`.
        let parent =
            std::iter::successors(Some(run.path.as_str()), |p| p.rsplit_once('/').map(|x| x.0))
                .skip(1)
                .find_map(|p| tags.get(p));
        let tag = parent.map_or_else(|| RUN_TAG.into(), |t| format!("{RUN_TAG}<{t}>"));
        out.push(Item {
            id: run.key.clone().unwrap_or_else(|| run.path.clone()),
            name: Some(match &run.key {
                Some(k) => format!("#key\u{0}{k}"),
                None => name_of(&tag, &run.s),
            }),
            tag,
            of: Of::Text,
            s: Some(run.s.clone()),
            label: run.key.clone().unwrap_or_else(|| quoted(&run.s)),
            base: b,
            cur: c,
        });
    }
    out
}

/// The baseline's and the render's items, matched: by id (key, tag and path, path), then a run
/// left over on both sides by its string.
fn matched(a: Option<&Record>, b: Option<&Record>) -> Vec<Item> {
    let mut out = b.map(|r| items(r, false)).unwrap_or_default();
    let by_id: HashMap<String, usize> = out
        .iter()
        .enumerate()
        .map(|(n, it)| (it.id.clone(), n))
        .collect();
    let mut left = Vec::new();
    for it in a.map(|r| items(r, true)).unwrap_or_default() {
        match by_id.get(&it.id) {
            Some(&n) if out[n].base.is_empty() => out[n].base = it.base,
            _ => left.push(it),
        }
    }
    for it in left {
        let by_s = |o: &Item| o.of == Of::Text && o.base.is_empty() && o.s == it.s;
        match out.iter().position(by_s).filter(|_| it.of == Of::Text) {
            Some(n) => out[n].base = it.base,
            None => out.push(it),
        }
    }
    out
}

/// The box around a set of boxes.
fn union(bs: &[TextBox]) -> Option<TextBox> {
    let (x0, y0, x1, y1) = bs.iter().fold(
        (f64::MAX, f64::MAX, f64::MIN, f64::MIN),
        |(x0, y0, x1, y1), b| {
            (
                x0.min(b[0]),
                y0.min(b[1]),
                x1.max(b[0] + b[2]),
                y1.max(b[1] + b[3]),
            )
        },
    );
    (!bs.is_empty()).then_some([x0, y0, x1 - x0, y1 - y0])
}

fn geometry(it: &Item, move_px: f64) -> Geometry {
    let r2 = crate::text::r2;
    match (union(&it.base), union(&it.cur)) {
        (None, _) => Geometry::Added,
        (_, None) => Geometry::Removed,
        (Some(p), Some(q)) => {
            let (dx, dy, dw, dh) = (q[0] - p[0], q[1] - p[1], q[2] - p[2], q[3] - p[3]);
            let far = |v: f64| v.abs() > move_px;
            if far(dw) || far(dh) {
                Geometry::Resized {
                    dw: r2(dw),
                    dh: r2(dh),
                }
            } else if far(dx) || far(dy) {
                Geometry::Moved {
                    dx: r2(dx),
                    dy: r2(dy),
                }
            } else {
                Geometry::Same
            }
        }
    }
}

/// Attribute the changed pixels of a `w × h` mask to the records' items.
pub(crate) fn attribute(
    mask: &[u8],
    w: usize,
    h: usize,
    a: Option<&Record>,
    b: Option<&Record>,
    sw: &Swaps,
    move_px: f64,
) -> Attribution {
    let items = matched(a, b);
    let geo: Vec<Geometry> = items.iter().map(|it| geometry(it, move_px)).collect();
    // Every candidate box as (area, item), the innermost first. On a tie the later item wins: a
    // child comes after its parent in a record, the runs after the elements, and the baseline's
    // leftover items (removed or unmatched) after all of the render's.
    let mut cands: Vec<(f64, usize, TextBox)> = Vec::new();
    for (n, it) in items.iter().enumerate() {
        let old = if geo[n] == Geometry::Same {
            &[][..]
        } else {
            &it.base[..]
        };
        for &bx in it.cur.iter().chain(old) {
            if bx[2] > 0.0 && bx[3] > 0.0 {
                cands.push((bx[2] * bx[3], n, bx));
            }
        }
    }
    cands.sort_by(|p, q| p.0.total_cmp(&q.0).then(q.1.cmp(&p.1)));
    // The changed pixels by row, so a box visits only the changed pixels inside it.
    let mut rows: Vec<Vec<usize>> = vec![Vec::new(); h];
    for (i, _) in mask.iter().enumerate().filter(|(_, v)| **v != 0) {
        rows[i / w].push(i % w);
    }
    let mut owner = vec![u32::MAX; w * h];
    let clamp = |v: f64, max: usize| (v.max(0.0) as usize).min(max);
    for &(_, n, bx) in &cands {
        let (x0, x1) = (clamp(bx[0].floor(), w), clamp((bx[0] + bx[2]).ceil(), w));
        for (y, row) in rows
            .iter()
            .enumerate()
            .take(clamp((bx[1] + bx[3]).ceil(), h))
            .skip(clamp(bx[1].floor(), h))
        {
            let from = row.partition_point(|&x| x < x0);
            for &x in row[from..].iter().take_while(|&&x| x < x1) {
                if owner[y * w + x] == u32::MAX {
                    owner[y * w + x] = n as u32;
                }
            }
        }
    }
    let mut px = vec![0usize; items.len()];
    let mut by_colour = vec![[0usize; MAX_SWAPS]; items.len()];
    let mut by_cluster: HashMap<(usize, u8), usize> = HashMap::new();
    let mut unattributed_px = 0;
    for (y, row) in rows.iter().enumerate() {
        for &x in row {
            let i = y * w + x;
            match owner[i] {
                u32::MAX => unattributed_px += 1,
                n => {
                    let n = n as usize;
                    px[n] += 1;
                    if let Some(c) = by_colour[n].get_mut(sw.of_pixel[i] as usize) {
                        *c += 1;
                    }
                    if (sw.of_cluster[i] as usize) < sw.pairs.len() {
                        *by_cluster.entry((n, sw.of_cluster[i])).or_default() += 1;
                    }
                }
            }
        }
    }
    let bx_of = |it: &Item| union(&it.base).or_else(|| union(&it.cur));
    let mut present = Present::default();
    for it in &items {
        present.ids.insert(it.id.clone(), it.name.clone());
        if let Some(n) = &it.name {
            present.named.entry(n.clone()).or_default().push(Seen {
                id: it.id.clone(),
                name: it.name.clone(),
                tag: it.tag.clone(),
                bx: bx_of(it),
            });
        }
        present.tags.insert(it.tag.clone());
    }
    let boxes: Vec<Option<TextBox>> = items.iter().map(bx_of).collect();
    let mut parts: Vec<Vec<Part>> = vec![Vec::new(); items.len()];
    let mut keys: Vec<_> = by_cluster.into_iter().collect();
    keys.sort();
    for ((n, k), px) in keys {
        let (from, to) = sw.pairs[k as usize].clone();
        parts[n].push(Part { from, to, px });
    }
    let mut elements: Vec<ElementChange> = items
        .into_iter()
        .enumerate()
        .filter(|&(n, _)| px[n] > 0 || geo[n] != Geometry::Same)
        .map(|(n, it)| ElementChange {
            id: it.id,
            of: it.of,
            s: it.s,
            label: it.label,
            px: px[n],
            colour: dominant(&by_colour[n]),
            geometry: geo[n],
            tag: it.tag,
            name: it.name,
            bx: boxes[n],
            parts: std::mem::take(&mut parts[n]),
        })
        .collect();
    elements.sort_by(|p, q| q.px.cmp(&p.px).then_with(|| p.id.cmp(&q.id)));
    Attribution {
        elements,
        unattributed_px,
        present,
    }
}

/// The cluster with the most pixels (the first on a tie), if any.
fn dominant(counts: &[usize; MAX_SWAPS]) -> Option<usize> {
    let (k, &n) = counts.iter().enumerate().fold(
        (0, &0),
        |best, (k, n)| if *n > *best.1 { (k, n) } else { best },
    );
    (n > 0).then_some(k)
}
