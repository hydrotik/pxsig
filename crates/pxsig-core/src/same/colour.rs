//! Colour swaps: the old→new colours of the changed pixels, an extension of the colour rule
//! (`color.rs`). Only pixels flat in both images take part (3×3 luminance range under
//! [`FLAT_RANGE`](crate::color::FLAT_RANGE)), so anti-aliased edges never form a pair. The pairs
//! are clustered greedily, the most frequent first: a pair joins the first cluster whose old and
//! new centroids are each within [`CLUSTER_DELTA_E`] (CIEDE2000), or starts a new one.

use std::collections::{BTreeMap, HashMap};

use serde::Serialize;

use super::r3;
use crate::color::{delta_e00, flat, lab, rgb, Rgba};
use crate::detail::luminance;

/// The largest CIEDE2000 distance from a cluster's old and new centroids at which a pair joins it.
pub const CLUSTER_DELTA_E: f64 = 2.0;
/// The most clusters listed.
pub const MAX_SWAPS: usize = 8;
/// The smallest share a listed cluster has; smaller ones go to `otherShare`.
pub const MIN_LISTED_SHARE: f64 = 0.05;

/// One cluster of colour swaps: its most frequent old and new colours, its pixels and its share of
/// the flat changed pixels.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Swap {
    pub from: String,
    pub to: String,
    pub px: usize,
    pub share: f64,
}

/// The swaps of one member, and each changed pixel's listed cluster (for the elements).
pub(crate) struct Swaps {
    pub flat_px: usize,
    pub listed: Vec<Swap>,
    pub other_share: f64,
    pub coverage: f64,
    /// Per pixel (`w*h`): the index in `listed` of its cluster, or `NONE`.
    pub of_pixel: Vec<u8>,
}

const NONE: u8 = u8::MAX;

struct Cluster {
    old: [f64; 3],
    new: [f64; 3],
    px: usize,
    olds: BTreeMap<[u8; 3], usize>,
    news: BTreeMap<[u8; 3], usize>,
}

impl Cluster {
    fn add(&mut self, (p, q): ([u8; 3], [u8; 3]), (lp, lq): ([f64; 3], [f64; 3]), n: usize) {
        let (t, f) = ((self.px + n) as f64, n as f64);
        for k in 0..3 {
            self.old[k] += (lp[k] - self.old[k]) * f / t;
            self.new[k] += (lq[k] - self.new[k]) * f / t;
        }
        self.px += n;
        *self.olds.entry(p).or_default() += n;
        *self.news.entry(q).or_default() += n;
    }
}

/// The colour that the most pixels had (the smallest on a tie), as `#RRGGBB`.
fn modal(m: &BTreeMap<[u8; 3], usize>) -> String {
    let (c, _) = m
        .iter()
        .fold(
            None,
            |best: Option<(&[u8; 3], usize)>, (c, &n)| match best {
                Some((_, bn)) if bn >= n => best,
                _ => Some((c, n)),
            },
        )
        .unwrap_or((&[0, 0, 0], 0));
    format!("#{:02X}{:02X}{:02X}", c[0], c[1], c[2])
}

/// Cluster the flat changed pixels of two same-size images. `mask` is `w*h`, non-zero where a
/// pixel changed (and is not masked). A pixel whose colour is the same once both are flattened onto
/// white (only its alpha changed) is no swap and is left out.
pub(crate) fn swaps(mask: &[u8], base: Rgba, cur: Rgba) -> Swaps {
    let ((a, w, h), (b, ..)) = (base, cur);
    let mut of_pixel = vec![NONE; w * h];
    let changed: Vec<usize> = (0..w * h).filter(|&i| mask[i] != 0).collect();
    let (la, lb) = if changed.is_empty() {
        (Vec::new(), Vec::new())
    } else {
        (luminance(a, w, h), luminance(b, w, h))
    };
    let mut pairs: HashMap<([u8; 3], [u8; 3]), Vec<usize>> = HashMap::new();
    for &i in &changed {
        let (x, y) = (i % w, i / w);
        let (p, q) = (rgb(a, i), rgb(b, i));
        if p != q && flat(&la, w, h, x, y) && flat(&lb, w, h, x, y) {
            pairs.entry((p, q)).or_default().push(i);
        }
    }
    let flat_px: usize = pairs.values().map(Vec::len).sum();
    let mut order: Vec<_> = pairs.into_iter().collect();
    order.sort_by(|(k1, v1), (k2, v2)| v2.len().cmp(&v1.len()).then(k1.cmp(k2)));
    let mut clusters: Vec<Cluster> = Vec::new();
    let mut member: Vec<usize> = Vec::with_capacity(order.len());
    for ((p, q), px) in &order {
        let (lp, lq) = (lab(*p), lab(*q));
        let near = |c: &Cluster| {
            delta_e00(c.old, lp) <= CLUSTER_DELTA_E && delta_e00(c.new, lq) <= CLUSTER_DELTA_E
        };
        let k = clusters.iter().position(near).unwrap_or_else(|| {
            clusters.push(Cluster {
                old: lp,
                new: lq,
                px: 0,
                olds: BTreeMap::new(),
                news: BTreeMap::new(),
            });
            clusters.len() - 1
        });
        clusters[k].add((*p, *q), (lp, lq), px.len());
        member.push(k);
    }
    // Largest first; a stable sort keeps the earlier cluster first on a tie.
    let mut rank: Vec<usize> = (0..clusters.len()).collect();
    rank.sort_by(|&i, &j| clusters[j].px.cmp(&clusters[i].px));
    let total = flat_px.max(1) as f64;
    let listed_ids: Vec<usize> = rank
        .into_iter()
        .take(MAX_SWAPS)
        .take_while(|&k| clusters[k].px as f64 / total >= MIN_LISTED_SHARE)
        .collect();
    let mut slot = vec![NONE; clusters.len()];
    for (n, &k) in listed_ids.iter().enumerate() {
        slot[k] = n as u8;
    }
    for ((_, px), &k) in order.iter().zip(&member) {
        for &i in px {
            of_pixel[i] = slot[k];
        }
    }
    let coverage: f64 = listed_ids
        .iter()
        .map(|&k| clusters[k].px as f64 / total)
        .sum();
    Swaps {
        flat_px,
        listed: listed_ids
            .iter()
            .map(|&k| Swap {
                from: modal(&clusters[k].olds),
                to: modal(&clusters[k].news),
                px: clusters[k].px,
                share: r3(clusters[k].px as f64 / total),
            })
            .collect(),
        other_share: if flat_px == 0 {
            0.0
        } else {
            r3(1.0 - coverage)
        },
        coverage: r3(coverage),
        of_pixel,
    }
}
