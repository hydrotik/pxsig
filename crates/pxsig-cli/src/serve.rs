//! `pxsig serve`: a long-lived engine over stdio, one JSON
//! request per line → one JSON response per line. Removes the process start
//! (~30 ms) from every call the dashboard server and the Storybook addon make.
//!
//!   → {"id":1,"method":"compare","params":{"png":"a.png","sig":"a.pxsig.json"}}
//!   ← {"id":1,"result":{"pass":true,"metrics":{…}}}
//!
//! Methods: ping · capture · compare (+ outDir: write artifacts) · check · baseline · trim · diff ·
//! affected · react-plan · react-diff (the commands' parameters, `react.rs`) · perf (the
//! performance signature's statistics, `pxsig_core::perf`).
//! Paths are resolved against the process cwd (or `root` where a method takes one).

use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};

use anyhow::{anyhow, Context, Result};
use serde_json::{json, Value};

use crate::batch::{self, BaselineOpts, CheckOpts};
use crate::gate::{self, GateSpec};
use crate::{affected, io};

fn s<'a>(p: &'a Value, k: &str) -> Result<&'a str> {
    p[k].as_str()
        .ok_or_else(|| anyhow!("missing string param `{k}`"))
}

/// The whole-number param `k`, `default` when it is absent. A value `T` cannot hold (a `tolerance`
/// over 255), a negative number or a fraction is refused, as the command line refuses it.
fn uint<T: TryFrom<u64>>(p: &Value, k: &str, default: T) -> Result<T> {
    if p[k].is_null() {
        return Ok(default);
    }
    p[k].as_u64()
        .and_then(|n| T::try_from(n).ok())
        .ok_or_else(|| {
            anyhow!(
                "invalid value {} for `{k}`: not a whole number that fits {}",
                p[k],
                std::any::type_name::<T>()
            )
        })
}

fn only(p: &Value) -> Option<std::collections::HashSet<String>> {
    p["only"].as_array().map(|a| {
        a.iter()
            .filter_map(|x| x.as_str().map(String::from))
            .collect()
    })
}

fn gate_of(p: &Value) -> Result<GateSpec> {
    Ok(if p["gate"].is_object() {
        serde_json::from_value(p["gate"].clone())?
    } else {
        GateSpec::default()
    })
}

fn dispatch(method: &str, p: &Value) -> Result<Value> {
    match method {
        "ping" => Ok(
            json!({ "pong": true, "version": env!("CARGO_PKG_VERSION"), "threads": rayon::current_num_threads() }),
        ),
        "capture" => {
            let grid = batch::clamp_grid(uint(p, "grid", batch::GRID)?);
            let min_cell = match p["minCellPx"] {
                Value::Null => None,
                _ => Some(uint(p, "minCellPx", 0)?),
            };
            // `env`: the environment the render was made in, written into the header as is.
            let extra = p["env"]
                .is_object()
                .then(|| serde_json::Map::from_iter([("env".to_string(), p["env"].clone())]));
            let r = batch::capture_png_policy(
                &PathBuf::from(s(p, "png")?),
                &PathBuf::from(s(p, "out")?),
                grid,
                min_cell,
                // On unless asked off, as `baseline` writes an entry's baseline (the server's
                // approvals write through here); `pxsig capture` writes a plain spec v1 record
                // unless `--detail`.
                p["detail"].as_bool().unwrap_or(true),
                p.get("entry"),
                extra.as_ref(),
                // `boxes`: the render's text record, stored as the baseline's `boxes` section.
                p["boxes"].as_str().map(Path::new),
            )?;
            Ok(json!({ "sha256": r.sha256, "grid": r.config.grid, "detail": r.detail.is_some() }))
        }
        "compare" => {
            let sig = PathBuf::from(s(p, "sig")?);
            let b = batch::load_baseline(&sig)?;
            let g = gate::resolve(None, &gate::env_spec(), &gate_of(p)?, None);
            let png = PathBuf::from(s(p, "png")?);
            let j = batch::judge(
                &png,
                &batch::Render::read(&png)?,
                &b,
                &g,
                b.image.as_deref(),
            )?;
            // On-demand artifacts: the dashboard asks for a passing entry's diff images.
            if let Some(out) = p["outDir"].as_str() {
                io::write_diff_artifacts(
                    &PathBuf::from(out),
                    &io::stem_of(&sig),
                    &j.compare,
                    &j.row["metrics"],
                )?;
            }
            Ok(j.row)
        }
        "check" => batch::check(&CheckOpts {
            manifest: s(p, "manifest")?.into(),
            png_dir: s(p, "pngDir")?.into(),
            root: p["root"].as_str().unwrap_or(".").into(),
            out_dir: p["outDir"].as_str().map(PathBuf::from),
            artifacts: match p["artifacts"].as_str() {
                Some(a) => batch::Artifacts::parse(a)?,
                None => batch::Artifacts::Failed,
            },
            only: only(p),
            cache: p["cache"].as_str().map(PathBuf::from),
            history: p["history"].as_str().map(PathBuf::from),
            enforcement: p.get("enforcement").filter(|e| e.is_object()).cloned(),
            history_extra: p.get("historyExtra").filter(|e| e.is_object()).cloned(),
            base_png_dir: p["basePngDir"].as_str().map(PathBuf::from),
            tolerance: uint(p, "tolerance", batch::TOLERANCE)?,
            cli_gate: gate_of(p)?,
            env_gate: gate::env_spec(),
            // `env`: the run's env plan (`{ byId }`), so text records are compared like for like.
            env: if p["env"].is_object() {
                Some(serde_json::from_value(p["env"].clone())?)
            } else {
                None
            },
        }),
        "baseline" => batch::baseline(&BaselineOpts {
            manifest: s(p, "manifest")?.into(),
            png_dir: s(p, "pngDir")?.into(),
            root: p["root"].as_str().unwrap_or(".").into(),
            only: only(p),
            no_detail: p["detail"] == json!(false),
            env: if p["env"].is_object() {
                Some(serde_json::from_value(p["env"].clone())?)
            } else {
                None
            },
            // `allowMasks`: true, every entry; ids, those (as `pxsig baseline --allow-masks`).
            allow_masks: match &p["allowMasks"] {
                Value::Bool(true) => Some(None),
                Value::Array(_) => only(&json!({ "only": p["allowMasks"] })).map(Some),
                _ => None,
            },
        }),
        "diff" => {
            let (a, aw, ah) = io::decode_png(&PathBuf::from(s(p, "a")?))?;
            let (b, bw, bh) = io::decode_png(&PathBuf::from(s(p, "b")?))?;
            let d = pxsig_core::pixel_diff(
                &a,
                aw,
                ah,
                &b,
                bw,
                bh,
                uint(p, "tolerance", batch::TOLERANCE)?,
            );
            if let Some(mask) = p["mask"].as_str() {
                crate::write_mask(&PathBuf::from(mask), &d)?;
            }
            Ok(crate::diff_json(&d))
        }
        "trim" => batch::trim(&batch::TrimOpts {
            dir: s(p, "dir")?.into(),
            only: only(p),
            pad: uint(p, "pad", batch::TRIM_PAD)?,
            tolerance: uint(p, "tolerance", batch::TRIM_TOLERANCE)?,
        }),
        "affected" => {
            let root = PathBuf::from(p["root"].as_str().unwrap_or("."));
            let m = batch::load_manifest(&PathBuf::from(s(p, "manifest")?))?;
            let ch = match p["files"].as_array() {
                Some(a) => affected::changes_from_files(
                    &root,
                    &a.iter()
                        .filter_map(|x| x.as_str().map(String::from))
                        .collect::<Vec<_>>(),
                ),
                None => affected::changes_since(&root, p["since"].as_str().unwrap_or("main"))?,
            };
            affected::affected(&root, &m, &ch)
        }
        "react-plan" => crate::react::serve_plan(p),
        "react-diff" => crate::react::serve_diff(p),
        "perf" => perf_answer(p),
        other => Err(anyhow!("unknown method `{other}`")),
    }
}

/// `perf`: `timings` (each a `pxsig_core::perf::TimingInput`) and `counts` (each
/// `{ anchor, current }`, maps of count metrics) → `{ timings, counts }`, one answer per item in
/// order: its verdict (counts: the metrics that changed), or `{ error }` for that item alone.
fn perf_answer(p: &Value) -> Result<Value> {
    use pxsig_core::perf;
    fn items(p: &Value, key: &str) -> Result<Vec<Value>> {
        match &p[key] {
            Value::Null => Ok(vec![]),
            Value::Array(a) => Ok(a.clone()),
            _ => Err(anyhow!("`{key}` must be an array")),
        }
    }
    fn answer<T: serde::Serialize>(r: Result<T, String>) -> Value {
        match r.and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string())) {
            Ok(v) => v,
            Err(e) => json!({ "error": e }),
        }
    }
    #[derive(serde::Deserialize)]
    struct Counts {
        anchor: std::collections::BTreeMap<String, f64>,
        current: std::collections::BTreeMap<String, f64>,
    }
    let timings = items(p, "timings")?
        .into_iter()
        .map(|t| {
            answer(
                serde_json::from_value::<perf::TimingInput>(t)
                    .map_err(|e| e.to_string())
                    .and_then(|t| perf::evaluate(&t)),
            )
        })
        .collect::<Vec<_>>();
    let counts = items(p, "counts")?
        .into_iter()
        .map(|c| {
            answer(
                serde_json::from_value::<Counts>(c)
                    .map_err(|e| e.to_string())
                    .and_then(|c| perf::counts(&c.anchor, &c.current)),
            )
        })
        .collect::<Vec<_>>();
    Ok(json!({ "timings": timings, "counts": counts }))
}

pub fn run() -> Result<u8> {
    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout().lock();
    serve_lines(stdin.lock(), &mut stdout)?;
    Ok(0)
}

/// The loop: one answer per non-blank request line, until `input` ends. A request that fails
/// (bad JSON, an unknown method, a missing param) answers `{error}` and the loop goes on.
fn serve_lines(input: impl BufRead, out: &mut impl Write) -> Result<()> {
    for line in input.lines() {
        let line = line.context("reading stdin")?;
        if line.trim().is_empty() {
            continue;
        }
        let resp = match serde_json::from_str::<Value>(&line) {
            Ok(req) => {
                let id = req["id"].clone();
                let t = std::time::Instant::now();
                match dispatch(req["method"].as_str().unwrap_or(""), &req["params"]) {
                    Ok(result) => {
                        json!({ "id": id, "result": result, "ms": t.elapsed().as_secs_f64() * 1000.0 })
                    }
                    Err(e) => json!({ "id": id, "error": format!("{e:#}") }),
                }
            }
            Err(e) => json!({ "id": null, "error": format!("bad request: {e}") }),
        };
        writeln!(out, "{resp}")?;
        out.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod dispatch_tests;
#[cfg(test)]
mod perf_tests;
#[cfg(test)]
mod react_tests;

#[cfg(test)]
mod tests {
    use super::*;

    /// Feed `lines` to the loop; every answer, parsed.
    fn answers(lines: &[&str]) -> Vec<Value> {
        let mut out = Vec::new();
        serve_lines(lines.join("\n").as_bytes(), &mut out).unwrap();
        String::from_utf8(out)
            .unwrap()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect()
    }

    #[test]
    fn a_bad_request_answers_an_error_and_the_loop_keeps_running() {
        let a = answers(&[
            r#"{"id":1,"method":"nope","params":{}}"#,
            r#"{"id":2,"method":"compare","params":{}}"#,
            r#"{"id":3,"method":"trim"}"#,
            "{not json",
            "",
            "   ",
            r#"{"id":4,"params":{}}"#,
            r#"{"id":5,"method":"ping"}"#,
        ]);
        // Blank lines get no answer; every other line gets exactly one, in order.
        assert_eq!(a.len(), 6, "{a:?}");
        assert_eq!(a[0], json!({ "id": 1, "error": "unknown method `nope`" }));
        assert_eq!(
            a[1],
            json!({ "id": 2, "error": "missing string param `sig`" })
        );
        assert_eq!(
            a[2],
            json!({ "id": 3, "error": "missing string param `dir`" })
        );
        assert_eq!(a[3]["id"], Value::Null);
        assert!(
            a[3]["error"].as_str().unwrap().starts_with("bad request: "),
            "{}",
            a[3]
        );
        assert_eq!(a[4], json!({ "id": 4, "error": "unknown method ``" }));
        // After all of that, the loop still answers.
        assert_eq!(a[5]["id"], 5);
        assert_eq!(a[5]["result"]["pong"], true);
        assert!(a[5]["error"].is_null());
    }
}
