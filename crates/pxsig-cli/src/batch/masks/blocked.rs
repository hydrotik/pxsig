//! Masks no approval passes (`blocked`): over `LIMIT` of the capture together, on the story root,
//! or a mask the capture may not apply as asked; the reasons a row gets for each cause and the fix
//! for each.

use serde_json::{json, Map, Value};

use super::LIMIT;

/// A mask the capture found on the story root covers it from this share of the capture on.
const ROOT: f64 = 0.95;
/// What the capture can find wrong with a mask (`problems`, lib/capture/mask-measure.mjs and
/// mask-overflow.mjs), the reason each gives and its fix.
pub(super) const PROBLEMS: [(&str, &str, &str); 4] = [
    (
        "container",
        "mask on a container",
        "put data-volatile on the element that shows the value (a leaf)",
    ),
    (
        "reason",
        "mask needs a reason",
        "give data-volatile a reason, e.g. data-volatile=\"relative time\"",
    ),
    (
        "unmeasured",
        "mask not measured",
        "mask at most 500 elements, all there when the story is ready",
    ),
    (
        "overflow",
        "mask content outside its box",
        "let the data-volatile element's box hold all of its content",
    ),
];

/// A share as a whole percent, with a decimal where the whole number would read as the limit.
fn pct(x: f64, limit: f64) -> String {
    let p = x * 100.0;
    if p.round() == limit * 100.0 && x > limit {
        format!("{p:.1}%")
    } else {
        format!("{p:.0}%")
    }
}

/// What no approval can pass: `{ coverage?, root?, problems? }`, when the masks together cover
/// more than `LIMIT` of the capture (`coverage`, their share), one covers the story root (`root`,
/// selectors: the capture found it there and it covers `ROOT` of the capture), or the capture
/// found a mask it may not apply as asked (`problems`, as the record has them). None otherwise.
pub fn blocked(cur: Option<&Value>) -> Option<Value> {
    let cur = cur?;
    let mut out = Map::new();
    if let Some(p) = cur["problems"].as_array().filter(|p| !p.is_empty()) {
        out.insert("problems".into(), json!(p));
    }
    let coverage = cur["coverage"].as_f64().unwrap_or(0.0);
    if coverage > LIMIT {
        out.insert("coverage".into(), json!(coverage));
    }
    let root: Vec<&Value> = cur["masks"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|m| m["root"] == json!(true) && m["area"].as_f64().unwrap_or(0.0) >= ROOT)
        .map(|m| &m["selector"])
        .collect();
    if !root.is_empty() {
        out.insert("root".into(), json!(root));
    }
    (!out.is_empty()).then_some(Value::Object(out))
}

/// The causes of a block, in this order: each problem the capture found (its `kind` is the code),
/// then `coverage`, then `root`; each with the reason a blocked row gets for it (`mask on a
/// container: …`, `masks cover 62% of the capture, over 50%`, `a mask covers the story root:
/// #storybook-root > *`). A row carries them as `masksBlocked.causes`, `[{ code, reason }]`, so a
/// reader tells the causes apart by `code`, never by the words.
pub fn blocked_causes(b: &Value) -> Vec<(&'static str, String)> {
    let mut out: Vec<(&'static str, String)> = b["problems"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|p| {
            let (kind, word, _) = PROBLEMS.iter().find(|(k, ..)| p["kind"] == *k)?;
            Some((
                *kind,
                format!("{word}: {}", p["element"].as_str().unwrap_or("")),
            ))
        })
        .collect();
    if let Some(c) = b["coverage"].as_f64() {
        out.push((
            "coverage",
            format!(
                "masks cover {} of the capture, over {:.0}%",
                pct(c, LIMIT),
                LIMIT * 100.0
            ),
        ));
    }
    let root: Vec<&str> = b["root"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    if !root.is_empty() {
        out.push((
            "root",
            format!("a mask covers the story root: {}", root.join(", ")),
        ));
    }
    out
}

/// The reasons a blocked row gets ([blocked_causes] without their codes).
pub fn blocked_reasons(b: &Value) -> Vec<String> {
    blocked_causes(b).into_iter().map(|(_, r)| r).collect()
}

/// The fix for each cause of a block (lib/mask-words.mjs says the same).
pub fn blocked_fixes(b: &Value) -> Vec<&'static str> {
    let p = b["problems"].as_array();
    let has = |k: &str| p.is_some_and(|p| p.iter().any(|x| x["kind"] == k));
    let root = b["root"].as_array().is_some_and(|r| !r.is_empty());
    PROBLEMS
        .iter()
        .map(|(k, _, fix)| (has(k), *fix))
        .chain([
            (b["coverage"].is_number(), "make the masks smaller"),
            (root, "mask the value, not the story root"),
        ])
        .filter_map(|(on, fix)| on.then_some(fix))
        .collect()
}
