//! `.psig` files: `cat` (git's textconv), `pack` (spec v1 records into baselines) and `attach`.

use std::path::{Path, PathBuf};

use anyhow::{bail, Context, Result};
use serde_json::{json, Value};

use crate::io;

// --- .psig: cat / pack -----------------------------------------------------------

/// The run strings of a `boxes` section (the text record), in record order.
fn run_strings(s: &pxsig_core::psig::Section) -> Result<Vec<String>, String> {
    let v: Value = serde_json::from_slice(&s.data()?).map_err(|e| format!("not JSON: {e}"))?;
    let runs = v["runs"].as_array().ok_or("no runs")?;
    Ok(runs
        .iter()
        .map(|r| r["s"].as_str().unwrap_or("").to_owned())
        .collect())
}

/// What `cat` prints after the header for a `.psig`'s sections: each `boxes` section's run strings,
/// one a line, JSON-quoted (so a space or a line break shows in `git diff`). Never an error, since
/// git's textconv must not fail: an unreadable section says so in its line.
fn section_lines(sections: &[pxsig_core::psig::Section]) -> Vec<String> {
    let mut out = Vec::new();
    for s in sections.iter().filter(|s| s.name() == "boxes") {
        match run_strings(s) {
            Ok(runs) => {
                out.push(format!("--- boxes: {} runs", runs.len()));
                out.extend(runs.iter().map(|r| Value::from(r.as_str()).to_string()));
            }
            Err(e) => out.push(format!("--- boxes: unreadable ({e})")),
        }
    }
    out
}

pub(super) fn cmd_cat(file: &Path, image: Option<PathBuf>) -> Result<u8> {
    let bytes = std::fs::read(file).with_context(|| format!("reading {}", file.display()))?;
    let mut lines = Vec::new();
    let header = if pxsig_core::psig::is_psig(&bytes) {
        let p = pxsig_core::psig::decode(&bytes)
            .map_err(|e| anyhow::anyhow!("{}: {e}", file.display()))?;
        if let Some(out) = image {
            let img = p
                .image
                .as_ref()
                .with_context(|| format!("{} has no baseline image", file.display()))?;
            std::fs::write(&out, img).with_context(|| format!("writing {}", out.display()))?;
        }
        lines = section_lines(&p.sections);
        p.header
    } else {
        if image.is_some() {
            bail!(
                "{} is a .pxsig.json: it has no baseline image",
                file.display()
            );
        }
        let mut v: Value = serde_json::from_slice(&bytes)
            .with_context(|| format!("{} is not a baseline", file.display()))?;
        if let Value::Object(o) = &mut v {
            o.remove("sig");
        }
        v
    };
    println!("{}", serde_json::to_string_pretty(&header)?);
    for l in lines {
        println!("{l}");
    }
    Ok(0)
}

#[derive(serde::Deserialize)]
struct PackItem {
    sig: PathBuf,
    out: PathBuf,
    #[serde(default)]
    image: Option<PathBuf>,
    #[serde(default)]
    entry: Option<Value>,
}

fn pack_one(it: &PackItem) -> Result<Value> {
    let raw = std::fs::read(&it.sig).with_context(|| format!("reading {}", it.sig.display()))?;
    let record: pxsig_core::PxsigRecord = serde_json::from_slice(&raw)
        .with_context(|| format!("{} is not a spec v1 record", it.sig.display()))?;
    let image = match &it.image {
        Some(p) => Some(std::fs::read(p).with_context(|| format!("reading {}", p.display()))?),
        None => None,
    };
    io::write_baseline(
        &it.out,
        &record,
        image.as_deref(),
        it.entry.as_ref(),
        None,
        &[],
    )?;
    // Read it back: the packed record and image must equal their sources exactly. The record is
    // compared with the source file as JSON, so a key the typed record would drop fails here
    // (`"detail": null` is the one way to write no detail).
    let back =
        pxsig_core::psig::decode(&std::fs::read(&it.out)?).map_err(|e| anyhow::anyhow!(e))?;
    let mut source: Value = serde_json::from_slice(&raw)?;
    if source.get("detail") == Some(&Value::Null) {
        source.as_object_mut().map(|o| o.remove("detail"));
    }
    if serde_json::to_value(&back.record)? != source || back.image != image {
        bail!("{}: read-back differs from its sources", it.out.display());
    }
    Ok(
        json!({ "out": it.out, "bytes": std::fs::metadata(&it.out)?.len(), "image": image.is_some() }),
    )
}

pub(super) fn cmd_pack(
    sig: Option<PathBuf>,
    out: Option<PathBuf>,
    image: Option<PathBuf>,
    entry: Option<String>,
    plan: Option<PathBuf>,
    as_json: bool,
) -> Result<u8> {
    use rayon::prelude::*;
    let items: Vec<PackItem> = match (plan, sig) {
        (Some(p), None) => serde_json::from_slice(
            &std::fs::read(&p).with_context(|| format!("reading {}", p.display()))?,
        )?,
        (None, Some(sig)) => {
            let out = out.context("--out is required")?;
            let entry = entry
                .map(|e| serde_json::from_str(&e))
                .transpose()
                .context("--entry is not JSON")?;
            vec![PackItem {
                sig,
                out,
                image,
                entry,
            }]
        }
        _ => bail!("give a record and --out, or --plan"),
    };
    let t0 = std::time::Instant::now();
    let res: Vec<(usize, Result<Value>)> = items
        .par_iter()
        .enumerate()
        .map(|(i, it)| (i, pack_one(it)))
        .collect();
    let errors: Vec<String> = res
        .iter()
        .filter_map(|(i, r)| {
            r.as_ref()
                .err()
                .map(|e| format!("{}: {e:#}", items[*i].sig.display()))
        })
        .collect();
    let bytes: u64 = res
        .iter()
        .filter_map(|(_, r)| r.as_ref().ok())
        .map(|v| v["bytes"].as_u64().unwrap_or(0))
        .sum();
    let summary = json!({ "packed": items.len() - errors.len(), "failed": errors.len(), "bytes": bytes, "elapsedMs": t0.elapsed().as_secs_f64() * 1000.0 });
    if as_json {
        println!("{}", json!({ "summary": summary, "errors": errors }));
    } else {
        println!(
            "[pxsig] packed {} of {} ({} bytes)",
            items.len() - errors.len(),
            items.len(),
            bytes
        );
        for e in &errors {
            eprintln!("  {e}");
        }
    }
    Ok(if errors.is_empty() { 0 } else { 2 })
}

/// The stored record, to compare key for key (`"detail": null` is no detail, as in `pack`).
fn stored_record(header: &Value) -> Option<Value> {
    let mut r = header.get("record")?.clone();
    if r.get("detail") == Some(&Value::Null) {
        r.as_object_mut().map(|o| o.remove("detail"));
    }
    Some(r)
}

/// Attach `img` to `p` and write it to `psig`: checked in memory first, then written through a
/// temporary name, so a failed check leaves the file as it was.
fn attach_to(psig: &Path, p: &pxsig_core::psig::Psig, img: &[u8]) -> Result<()> {
    // Every top-level key this version does not own (`env`, or one a later version added) is kept,
    // and every section other than `sig` and `image` (`boxes`, or one a later version added).
    let extra = pxsig_core::psig::extras(&p.header);
    let bytes = pxsig_core::psig::encode(
        &p.record,
        Some(img),
        p.header.get("entry"),
        Some(&extra),
        &p.sections,
    )
    .map_err(|e| anyhow::anyhow!(e))?;
    let back = pxsig_core::psig::decode(&bytes).map_err(|e| anyhow::anyhow!(e))?;
    if back.sig != p.sig {
        bail!("{}: signature changed on attach", psig.display());
    }
    // The record as stored, key for key (not the typed record, which would hide a dropped key).
    if stored_record(&back.header) != stored_record(&p.header) {
        bail!("{}: record changed on attach", psig.display());
    }
    if pxsig_core::psig::extras(&back.header) != extra {
        bail!("{}: header keys changed on attach", psig.display());
    }
    if back.sections != p.sections {
        bail!("{}: sections changed on attach", psig.display());
    }
    let tmp = psig.with_extension(format!("tmp{}", std::process::id()));
    std::fs::write(&tmp, &bytes).with_context(|| format!("writing {}", tmp.display()))?;
    std::fs::rename(&tmp, psig).with_context(|| format!("writing {}", psig.display()))
}

pub(super) fn cmd_attach(psig: &Path, png: &Path, as_json: bool) -> Result<u8> {
    let p = pxsig_core::psig::decode(
        &std::fs::read(psig).with_context(|| format!("reading {}", psig.display()))?,
    )
    .map_err(|e| anyhow::anyhow!("{}: {e}", psig.display()))?;
    if p.image.is_some() {
        bail!(
            "{} already has a baseline image: refusing to replace it",
            psig.display()
        );
    }
    let img = std::fs::read(png).with_context(|| format!("reading {}", png.display()))?;
    io::decode_png_bytes(&img, png)?; // must be a readable PNG
    attach_to(psig, &p, &img)?;
    if as_json {
        println!("{}", json!({ "attached": psig, "bytes": img.len() }));
    } else {
        println!(
            "[pxsig] attached {} ({} bytes) to {}",
            png.display(),
            img.len(),
            psig.display()
        );
    }
    Ok(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::batch;

    /// Every committed `.psig` in this repository (written by earlier versions), by path.
    fn committed_psigs() -> Vec<PathBuf> {
        fn walk(d: &Path, out: &mut Vec<PathBuf>) {
            for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
                let p = e.path();
                if p.is_dir() {
                    walk(&p, out);
                } else if io::is_psig_path(&p) {
                    out.push(p);
                }
            }
        }
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/dashboard/.pxsig");
        let mut out = Vec::new();
        walk(&root.join("baselines"), &mut out);
        out.sort();
        out
    }

    #[test]
    fn committed_baselines_decode_and_re_encode_byte_for_byte() {
        // Pin: a file an earlier pxsig wrote reads, and writing back what was read gives the same
        // bytes, so nothing this version adds can change an existing baseline.
        let files = committed_psigs();
        assert!(
            files.len() > 50,
            "found {} committed baselines",
            files.len()
        );
        for f in files {
            let bytes = std::fs::read(&f).unwrap();
            let p = pxsig_core::psig::decode(&bytes).unwrap();
            let extra = pxsig_core::psig::extras(&p.header);
            let again = pxsig_core::psig::encode(
                &p.record,
                p.image.as_deref(),
                p.header.get("entry"),
                Some(&extra),
                &p.sections,
            )
            .unwrap();
            assert!(again == bytes, "{} re-encodes differently", f.display());
            // No section beyond sig, image and a readable text record (`text: true`), so `cat`
            // prints what it printed before, plus that record.
            assert!(
                p.sections
                    .iter()
                    .all(|s| matches!(s.name(), "sig" | "image" | "boxes")),
                "{}",
                f.display()
            );
            let lines = section_lines(&p.sections);
            assert!(
                !lines.iter().any(|l| l.contains("unreadable")),
                "{}",
                f.display()
            );
        }
    }

    #[test]
    fn attach_keeps_a_boxes_section_and_one_it_does_not_know() {
        use pxsig_core::psig::Section;
        let d = std::env::temp_dir().join(format!("pxsig-attach-sec-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        let png = d.join("a.png");
        let px: Vec<u8> = (0..16 * 16)
            .flat_map(|i| [(i % 251) as u8, 9, 9, 255])
            .collect();
        io::encode_png_pub(&png, 16, 16, &px).unwrap();
        let rec =
            batch::capture_png(&png, &d.join("tmp.pxsig.json"), 16, false, None, None).unwrap();
        let boxes = json!({ "v": 1, "runs": [{ "s": "1 " }, { "s": "new\n" }] });
        let later = Section {
            meta: json!({ "name": "later", "encoding": "zstd" }),
            body: b"opaque".to_vec(),
        };
        let kept = vec![Section::json("boxes", &boxes, None).unwrap(), later];
        let sig = d.join("a.psig");
        io::write_baseline(&sig, &rec, None, None, None, &kept).unwrap();
        cmd_attach(&sig, &png, true).unwrap();
        let p = pxsig_core::psig::decode(&std::fs::read(&sig).unwrap()).unwrap();
        assert!(p.image.is_some());
        // Kept as stored: the table entries (with the lengths and hashes they were written with)
        // and the bytes, the unknown encoding included.
        let stored = pxsig_core::psig::decode(
            &pxsig_core::psig::encode(&rec, None, None, None, &kept).unwrap(),
        )
        .unwrap();
        assert_eq!(p.sections, stored.sections);
        assert_eq!(
            section_lines(&p.sections),
            ["--- boxes: 2 runs", "\"1 \"", "\"new\\n\""]
        );
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn cat_says_when_a_boxes_section_cannot_be_read() {
        use pxsig_core::psig::Section;
        let bad = Section {
            meta: json!({ "name": "boxes", "encoding": "deflate" }),
            body: b"not deflate".to_vec(),
        };
        let lines = section_lines(&[bad]);
        assert_eq!(lines.len(), 1);
        assert!(lines[0].starts_with("--- boxes: unreadable ("), "{lines:?}");
    }

    #[test]
    fn attach_keeps_every_header_key_it_does_not_own() {
        let d = std::env::temp_dir().join(format!("pxsig-attach-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        let png = d.join("a.png");
        let px: Vec<u8> = (0..16 * 16)
            .flat_map(|i| [(i % 251) as u8, 30, 90, 255])
            .collect();
        io::encode_png_pub(&png, 16, 16, &px).unwrap();
        // A signature-only baseline that records an environment and a key from a later version.
        let sig = d.join("a.psig");
        let mut extra = serde_json::Map::new();
        extra.insert("env".into(), json!({ "v": 1, "id": "1111222233334444" }));
        extra.insert("later".into(), json!(true));
        let rec =
            batch::capture_png(&png, &d.join("tmp.pxsig.json"), 16, false, None, None).unwrap();
        io::write_baseline(
            &sig,
            &rec,
            None,
            Some(&json!({ "id": "a" })),
            Some(&extra),
            &[],
        )
        .unwrap();
        cmd_attach(&sig, &png, true).unwrap();
        let h = pxsig_core::psig::header(&std::fs::read(&sig).unwrap()).unwrap();
        assert_eq!(h["env"]["id"], json!("1111222233334444"));
        assert_eq!(h["later"], json!(true));
        assert_eq!(h["entry"]["id"], json!("a"));
        assert!(h["sections"]
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s["name"] == json!("image")));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn pack_and_attach_keep_record_keys_a_later_version_added() {
        let d = std::env::temp_dir().join(format!("pxsig-attach-rec-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        let png = d.join("a.png");
        let px: Vec<u8> = (0..64 * 64)
            .flat_map(|i| [((i * 7) % 251) as u8, (i % 64) as u8, 90, 255])
            .collect();
        io::encode_png_pub(&png, 64, 64, &px).unwrap();
        let rec =
            batch::capture_png(&png, &d.join("tmp.pxsig.json"), 16, true, None, None).unwrap();
        // The record with a key this version does not know at each level it models.
        let mut v = serde_json::to_value(&rec).unwrap();
        assert!(v["detail"].is_object(), "a record with a detail channel");
        v["later"] = json!({ "k": 1 });
        v["config"]["laterConfig"] = json!("x");
        v["detail"]["laterDetail"] = json!([1, 2]);
        let src = d.join("later.pxsig.json");
        std::fs::write(&src, serde_json::to_string_pretty(&v).unwrap()).unwrap();
        let out = d.join("a.psig");
        let item = PackItem {
            sig: src,
            out: out.clone(),
            image: None,
            entry: None,
        };
        pack_one(&item).unwrap();
        let packed = pxsig_core::psig::header(&std::fs::read(&out).unwrap()).unwrap();
        assert_eq!(packed["record"]["later"], json!({ "k": 1 }));
        assert_eq!(packed["record"]["config"]["laterConfig"], json!("x"));
        assert_eq!(packed["record"]["detail"]["laterDetail"], json!([1, 2]));
        cmd_attach(&out, &png, true).unwrap();
        let bytes = std::fs::read(&out).unwrap();
        let p = pxsig_core::psig::decode(&bytes).unwrap();
        assert!(p.image.is_some());
        assert_eq!(
            p.header["record"], packed["record"],
            "attach kept the record as packed"
        );
        // Writing back what was read gives the same bytes, the unknown keys included.
        let extra = pxsig_core::psig::extras(&p.header);
        let again = pxsig_core::psig::encode(
            &p.record,
            p.image.as_deref(),
            p.header.get("entry"),
            Some(&extra),
            &p.sections,
        )
        .unwrap();
        assert!(again == bytes, "re-encodes differently");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn attach_takes_a_null_detail_and_leaves_the_file_when_a_check_fails() {
        let d = std::env::temp_dir().join(format!("pxsig-attach-null-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        let png = d.join("a.png");
        let px: Vec<u8> = (0..256)
            .flat_map(|i| [(i % 251) as u8, 40, 70, 255])
            .collect();
        io::encode_png_pub(&png, 16, 16, &px).unwrap();
        let rec = batch::capture_png(&png, &d.join("t.pxsig.json"), 16, false, None, None).unwrap();
        let (sig, img) = (d.join("b.psig"), std::fs::read(&png).unwrap());
        // A stored `"detail": null` is no detail, as pack reads it.
        io::write_baseline(&sig, &rec, None, None, None, &[]).unwrap();
        let mut p = pxsig_core::psig::decode(&std::fs::read(&sig).unwrap()).unwrap();
        p.header["record"]["detail"] = Value::Null;
        attach_to(&sig, &p, &img).unwrap();
        // A record that would not come back as stored (a key the typed record lacks) fails before
        // anything is written: the file is as it was.
        io::write_baseline(&sig, &rec, None, None, None, &[]).unwrap();
        let before = std::fs::read(&sig).unwrap();
        let mut p = pxsig_core::psig::decode(&before).unwrap();
        p.header["record"]["forced"] = json!(1);
        let err = attach_to(&sig, &p, &img).unwrap_err().to_string();
        assert!(err.ends_with("record changed on attach"), "{err}");
        assert_eq!(std::fs::read(&sig).unwrap(), before);
        let _ = std::fs::remove_dir_all(&d);
    }
}
