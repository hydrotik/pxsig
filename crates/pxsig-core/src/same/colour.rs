//! Colour swaps: the old→new colours of the changed pixels, an extension of the colour rule
//! (`color.rs`). Only pixels flat in both images take part (3×3 luminance range under
//! [`FLAT_RANGE`](crate::color::FLAT_RANGE)), so the anti-aliased edges of contrasting shapes form
//! no pair.
//!
//! The pairs are first put in buckets on a [`BUCKET`]-wide CIELAB grid (old and new), then the
//! buckets are clustered greedily, the most frequent first: a bucket joins the first cluster whose
//! old and new centroids are each within [`CLUSTER_DELTA_E`] (CIEDE2000), or starts a new one. The
//! work is bounded: at most [`MAX_BUCKETS`] buckets are clustered and at most [`MAX_CLUSTERS`]
//! clusters are opened; the pixels of the rest count in `otherShare`.

use std::collections::{BTreeMap, HashMap};

use serde::Serialize;

use super::r3;
use crate::color::{delta_e00, flat, lab, rgb, Rgba};
use crate::detail::luminance;

/// The width of a bucket on each CIELAB axis (half the cluster distance, so a bucket's pairs are
/// all near each other).
pub const BUCKET: f64 = 1.0;
/// The most buckets clustered (the most frequent); the rest are not clustered.
pub const MAX_BUCKETS: usize = 4096;
/// The most clusters opened; a bucket that joins none of them once they are all open is not
/// clustered.
pub const MAX_CLUSTERS: usize = 64;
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
    /// Per pixel (`w*h`): its cluster, listed or not (an index in `pairs`), or `NONE` (not flat,
    /// or in a bucket past the caps).
    pub of_cluster: Vec<u8>,
    /// Every cluster's most frequent old and new colours, `#RRGGBB`.
    pub pairs: Vec<(String, String)>,
    /// The clusters opened (at most [`MAX_CLUSTERS`]).
    #[cfg_attr(not(test), allow(dead_code))]
    pub clusters: usize,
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

type Pair = ([u8; 3], [u8; 3]);

/// A bucket's key: old and new CIELAB, each axis divided by [`BUCKET`] and rounded.
fn bucket_of(lp: [f64; 3], lq: [f64; 3]) -> [i16; 6] {
    let q = |v: f64| (v / BUCKET).round() as i16;
    [q(lp[0]), q(lp[1]), q(lp[2]), q(lq[0]), q(lq[1]), q(lq[2])]
}

/// One bucket: its pixels, their mean old and new CIELAB, and its exact pairs.
#[derive(Default)]
struct Bucket {
    px: usize,
    old: [f64; 3],
    new: [f64; 3],
    pairs: Vec<(Pair, usize)>,
}

/// Cluster the flat changed pixels of two same-size images. `mask` is `w*h`, non-zero where a
/// pixel changed (and is not masked). A changed pixel that looks the same once both sides are
/// flattened onto white (white whose alpha changed, or a colour change under full transparency) is
/// no swap and is left out; an alpha change that shows on white is a swap.
pub(crate) fn swaps(mask: &[u8], base: Rgba, cur: Rgba) -> Swaps {
    let ((a, w, h), (b, ..)) = (base, cur);
    let mut of_pixel = vec![NONE; w * h];
    let any = mask.iter().any(|&v| v != 0);
    let (la, lb) = if any {
        (luminance(a, w, h), luminance(b, w, h))
    } else {
        (Vec::new(), Vec::new())
    };
    // The flat changed pixels' pair, or None.
    let pair = |i: usize| -> Option<Pair> {
        if mask[i] == 0 {
            return None;
        }
        let (p, q) = (rgb(a, i), rgb(b, i));
        let (x, y) = (i % w, i / w);
        (p != q && flat(&la, w, h, x, y) && flat(&lb, w, h, x, y)).then_some((p, q))
    };
    let mut pairs: HashMap<Pair, usize> = HashMap::new();
    for i in (0..w * h).filter(|_| any) {
        if let Some(k) = pair(i) {
            *pairs.entry(k).or_default() += 1;
        }
    }
    let flat_px: usize = pairs.values().sum();

    let mut labs: HashMap<[u8; 3], [f64; 3]> = HashMap::new();
    let mut lab_of = |c: [u8; 3]| *labs.entry(c).or_insert_with(|| lab(c));
    let mut buckets: HashMap<[i16; 6], Bucket> = HashMap::new();
    // In key order, so the buckets' means do not depend on the map's order.
    let mut pairs: Vec<(Pair, usize)> = pairs.into_iter().collect();
    pairs.sort();
    for &((p, q), n) in &pairs {
        let (lp, lq) = (lab_of(p), lab_of(q));
        let bk = buckets.entry(bucket_of(lp, lq)).or_default();
        let (t, f) = ((bk.px + n) as f64, n as f64);
        for k in 0..3 {
            bk.old[k] += (lp[k] - bk.old[k]) * f / t;
            bk.new[k] += (lq[k] - bk.new[k]) * f / t;
        }
        bk.px += n;
        bk.pairs.push(((p, q), n));
    }
    let mut order: Vec<([i16; 6], Bucket)> = buckets.into_iter().collect();
    order.sort_by(|(k1, b1), (k2, b2)| b2.px.cmp(&b1.px).then(k1.cmp(k2)));
    let mut clusters: Vec<Cluster> = Vec::new();
    // Each clustered bucket's cluster.
    let mut member: Vec<Option<usize>> = Vec::with_capacity(order.len());
    for (_, bk) in order.iter_mut().take(MAX_BUCKETS) {
        let near = |c: &Cluster| {
            delta_e00(c.old, bk.old) <= CLUSTER_DELTA_E
                && delta_e00(c.new, bk.new) <= CLUSTER_DELTA_E
        };
        let k = clusters.iter().position(near).or_else(|| {
            (clusters.len() < MAX_CLUSTERS).then(|| {
                clusters.push(Cluster {
                    old: bk.old,
                    new: bk.new,
                    px: 0,
                    olds: BTreeMap::new(),
                    news: BTreeMap::new(),
                });
                clusters.len() - 1
            })
        });
        if let Some(k) = k {
            bk.pairs.sort();
            for &(pq, n) in &bk.pairs {
                clusters[k].add(pq, (bk.old, bk.new), n);
            }
        }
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
    // Each clustered pair's cluster (MAX_CLUSTERS < NONE, so it fits a u8).
    let mut cluster_of: HashMap<Pair, u8> = HashMap::new();
    for ((_, bk), k) in order.iter().zip(&member) {
        if let Some(k) = *k {
            cluster_of.extend(bk.pairs.iter().map(|&(pq, _)| (pq, k as u8)));
        }
    }
    let mut of_cluster = vec![NONE; w * h];
    if !cluster_of.is_empty() {
        for (i, (v, c)) in of_pixel.iter_mut().zip(of_cluster.iter_mut()).enumerate() {
            if let Some(&k) = pair(i).and_then(|pq| cluster_of.get(&pq)) {
                *c = k;
                *v = slot[k as usize];
            }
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
        of_cluster,
        pairs: clusters
            .iter()
            .map(|c| (modal(&c.olds), modal(&c.news)))
            .collect(),
        clusters: clusters.len(),
    }
}
