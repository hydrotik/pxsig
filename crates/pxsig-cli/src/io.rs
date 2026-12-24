//! File IO for the CLI: PNG decode/encode, record writes, and the diff artifacts
//! (`<stem>.{baseline,current,diff}.png` + `<stem>.diff.html`, and the batch
//! `index.html` gallery).

use std::fs::{self, File, OpenOptions};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use anyhow::{bail, Context, Result};
use serde_json::Value;

use pxsig_core::{CompareResult, PixelDiff, PxsigRecord};

/// A path as pxsig prints it in JSON: `/`-separated on every OS (Windows gives `\`).
pub fn to_slash(p: &Path) -> String {
    let s = p.to_string_lossy();
    if std::path::MAIN_SEPARATOR == '\\' {
        s.replace('\\', "/")
    } else {
        s.into_owned()
    }
}

/// Decode any PNG to 8-bit RGBA (palette/gray/RGB expanded, 16-bit stripped).
pub fn decode_png(path: &Path) -> Result<(Vec<u8>, usize, usize)> {
    let bytes = fs::read(path).with_context(|| format!("PNG not found: {}", path.display()))?;
    decode_png_bytes(&bytes, path)
}

/// Decode PNG bytes (a file's, or the image section of a `.psig`); `path` only labels errors.
pub fn decode_png_bytes(bytes: &[u8], path: &Path) -> Result<(Vec<u8>, usize, usize)> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder
        .read_info()
        .with_context(|| format!("decoding {}", path.display()))?;
    // None when width × height × channels does not fit in memory (png 0.18).
    let size = reader
        .output_buffer_size()
        .with_context(|| format!("decoding {}: image too large", path.display()))?;
    let mut buf = vec![0; size];
    let info = reader
        .next_frame(&mut buf)
        .with_context(|| format!("decoding {}", path.display()))?;
    let (w, h) = (info.width as usize, info.height as usize);
    if w == 0 || h == 0 {
        bail!("PNG has zero dimensions: {}", path.display());
    }
    buf.truncate(info.buffer_size());
    let rgba = match info.color_type {
        png::ColorType::Rgba => buf,
        png::ColorType::Rgb => buf
            .as_chunks::<3>()
            .0
            .iter()
            .flat_map(|p| [p[0], p[1], p[2], 255])
            .collect(),
        png::ColorType::GrayscaleAlpha => buf
            .as_chunks::<2>()
            .0
            .iter()
            .flat_map(|p| [p[0], p[0], p[0], p[1]])
            .collect(),
        png::ColorType::Grayscale => buf.iter().flat_map(|&v| [v, v, v, 255]).collect(),
        png::ColorType::Indexed => bail!("unexpanded indexed PNG: {}", path.display()),
    };
    Ok((rgba, w, h))
}

/// Width and height from the PNG header, without decoding pixels.
pub fn png_size(path: &Path) -> Result<(usize, usize)> {
    let file = File::open(path).with_context(|| format!("PNG not found: {}", path.display()))?;
    let info = png::Decoder::new(std::io::BufReader::new(file))
        .read_info()
        .with_context(|| format!("reading {}", path.display()))?
        .info()
        .clone();
    Ok((info.width as usize, info.height as usize))
}

/// Write RGBA as an 8-bit PNG.
pub fn encode_png(path: &Path, w: usize, h: usize, rgba: &[u8]) -> Result<()> {
    let file = File::create(path).with_context(|| format!("writing {}", path.display()))?;
    png_to(BufWriter::new(file), w, h, rgba)
}

fn png_to(out: impl Write, w: usize, h: usize, rgba: &[u8]) -> Result<()> {
    let mut enc = png::Encoder::new(out, w as u32, h as u32);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    enc.write_header()?.write_image_data(rgba)?;
    Ok(())
}

/// True for a `.psig` container path (otherwise a spec v1 `.pxsig.json`).
pub fn is_psig_path(p: &Path) -> bool {
    p.extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("psig"))
}

/// Write a baseline: a `.psig` container (record, image, entry, extra header keys such as `env`,
/// and extra sections such as `boxes`) or a spec v1 `.pxsig.json` (which has no header or
/// sections, so `extra` and `sections` are not written there).
pub fn write_baseline(
    out: &Path,
    record: &PxsigRecord,
    image: Option<&[u8]>,
    entry: Option<&Value>,
    extra: Option<&serde_json::Map<String, Value>>,
    sections: &[pxsig_core::psig::Section],
) -> Result<()> {
    if let Some(dir) = out.parent() {
        fs::create_dir_all(dir)?;
    }
    let bytes = if is_psig_path(out) {
        pxsig_core::psig::encode(record, image, entry, extra, sections)
            .map_err(|e| anyhow::anyhow!(e))?
    } else {
        (serde_json::to_string_pretty(record)? + "\n").into_bytes()
    };
    write_replacing(out, &bytes)
}

/// The number in the next temporary name `write_replacing` makes.
static TMP_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Write `bytes` to `out` through a temporary name beside it (synced, then renamed), so a reader
/// never sees half a file. The name is new for each call (the pid and a counter; created only if it
/// does not exist), and on a failed write or rename this call's temporary file is removed.
pub fn write_replacing(out: &Path, bytes: &[u8]) -> Result<()> {
    write_replacing_with(out, bytes, &TMP_SEQ)
}

/// `write_replacing` numbering its temporary names from `seq` (a test passes its own counter).
fn write_replacing_with(
    out: &Path,
    bytes: &[u8],
    seq: &std::sync::atomic::AtomicU64,
) -> Result<()> {
    use std::sync::atomic::Ordering;
    // A name another writer left (a crashed run with this pid): the next number, a few times.
    let (tmp, mut f) = {
        let mut tries = 0;
        loop {
            let n = seq.fetch_add(1, Ordering::Relaxed);
            let tmp = out.with_extension(format!("tmp{}-{n}", std::process::id()));
            match OpenOptions::new().write(true).create_new(true).open(&tmp) {
                Ok(f) => break (tmp, f),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists && tries < 8 => tries += 1,
                Err(e) => {
                    return Err(e).with_context(|| format!("writing {}", tmp.display()));
                }
            }
        }
    };
    let written = f
        .write_all(bytes)
        .and_then(|()| f.sync_all())
        .with_context(|| format!("writing {}", tmp.display()))
        .and_then(|()| fs::rename(&tmp, out).with_context(|| format!("writing {}", out.display())));
    if written.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    written
}

/// `foo.png` → `foo.psig` (the default when `--out` is omitted).
pub fn default_sig_path(png: &Path) -> PathBuf {
    let s = png.to_string_lossy();
    let lower = s.to_lowercase();
    match lower.strip_suffix(".png") {
        Some(_) => PathBuf::from(format!("{}.psig", &s[..s.len() - 4])),
        None => PathBuf::from(format!("{s}.psig")),
    }
}

pub fn file_name(p: &Path) -> String {
    p.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// `<id>.pxsig.json` or `<id>.psig` → `<id>`.
pub fn stem_of(sig: &Path) -> String {
    let name = file_name(sig);
    let lower = name.to_lowercase();
    for ext in [".pxsig.json", ".psig"] {
        if lower.ends_with(ext) {
            return name[..name.len() - ext.len()].to_string();
        }
    }
    name
}

/// ISO-8601 UTC with milliseconds, like JS `Date#toISOString`.
pub fn iso_now() -> String {
    let d = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let secs = d.as_secs() as i64;
    let (days, rem) = (secs.div_euclid(86_400), secs.rem_euclid(86_400));
    // Howard Hinnant's civil_from_days.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60,
        d.subsec_millis()
    )
}

/// Render a JSON value the way a JS template literal would (`1`, not `1.0`).
fn js_display(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => match n.as_f64() {
            Some(f) if f.fract() == 0.0 && f.abs() < 1e15 => format!("{}", f as i64),
            _ => n.to_string(),
        },
        other => other.to_string(),
    }
}

/// `s` as HTML text or a quoted attribute value.
pub fn esc_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            c => out.push(c),
        }
    }
    out
}

/// `s` as one URL path segment: every byte but `A-Z a-z 0-9 - . _ ~` percent-encoded, so the
/// result is also safe in an HTML attribute.
pub fn url_segment(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                (b as char).to_string()
            }
            b => format!("%{b:02X}"),
        })
        .collect()
}

/// Write `<stem>.{baseline,current,diff}.png` + `<stem>.diff.html`; returns
/// the html and heatmap paths.
pub fn write_diff_artifacts(
    out_dir: &Path,
    stem: &str,
    r: &CompareResult,
    metrics: &Value,
) -> Result<(String, String)> {
    fs::create_dir_all(out_dir)?;
    let grid = r.metrics.grid;
    let scale = ((512.0 / grid as f64).round() as usize).max(4);
    let side = grid * scale;

    let upscale = |cell: &dyn Fn(usize) -> [u8; 3]| -> Vec<u8> {
        let mut px = vec![0u8; side * side * 4];
        for y in 0..side {
            for x in 0..side {
                let [r, g, b] = cell((y / scale) * grid + x / scale);
                let i = (y * side + x) * 4;
                px[i..i + 4].copy_from_slice(&[r, g, b, 255]);
            }
        }
        px
    };
    let rgb = |sig: &[u8], c: usize| [sig[c * 3], sig[c * 3 + 1], sig[c * 3 + 2]];

    let baseline_png = out_dir.join(format!("{stem}.baseline.png"));
    let current_png = out_dir.join(format!("{stem}.current.png"));
    let diff_png = out_dir.join(format!("{stem}.diff.png"));
    let diff_html = out_dir.join(format!("{stem}.diff.html"));

    encode_png(
        &baseline_png,
        side,
        side,
        &upscale(&|c| rgb(&r.base_sig, c)),
    )?;
    encode_png(&current_png, side, side, &upscale(&|c| rgb(&r.cur_sig, c)))?;
    encode_png(
        &diff_png,
        side,
        side,
        &upscale(&|c| {
            let [cr, cg, cb] = rgb(&r.cur_sig, c);
            let lum = (0.299 * cr as f64 + 0.587 * cg as f64 + 0.114 * cb as f64) * 0.25;
            [
                (lum + r.heat[c] as f64).min(255.0) as u8,
                lum as u8,
                lum as u8,
            ]
        }),
    )?;

    let rows: String = metrics
        .as_object()
        .map(|o| {
            o.iter()
                .map(|(k, v)| {
                    format!(
                        "<tr><td class=v>{}</td><td>{}</td></tr>",
                        esc_html(k),
                        esc_html(&js_display(v))
                    )
                })
                .collect::<Vec<_>>()
                .join("\n")
        })
        .unwrap_or_default();
    let html = format!(
        r#"<!doctype html><meta charset=utf-8><title>{title} pixel diff</title>
<style>body{{font-family:system-ui;margin:16px}}figure{{display:inline-block;margin:0 12px 0 0;text-align:center}}
img{{image-rendering:pixelated;width:{side}px;border:1px solid #ccc}}figcaption{{font-size:12px}}
table{{border-collapse:collapse;margin-top:12px}}td,th{{border:1px solid #ccc;padding:4px 8px;font:13px ui-monospace,monospace;text-align:right}}
th{{background:#f4f5f6;text-align:left}}.v{{text-align:left}}</style>
<h1>{title} — pixel fingerprint diff</h1>
<figure><img src="{b}"><figcaption>baseline (committed sig)</figcaption></figure>
<figure><img src="{c}"><figcaption>current render</figcaption></figure>
<figure><img src="{d}"><figcaption>diff heatmap (red = changed)</figcaption></figure>
<table><tr><th>metric</th><th>value</th></tr>
{rows}
</table>
"#,
        title = esc_html(stem),
        b = url_segment(&file_name(&baseline_png)),
        c = url_segment(&file_name(&current_png)),
        d = url_segment(&file_name(&diff_png)),
    );
    fs::write(&diff_html, html)?;
    Ok((to_slash(&diff_html), to_slash(&diff_png)))
}

/// The batch `index.html`: one row per check row (with the stem its artifacts are written under,
/// `write_diff_artifacts`), each linking to its `<stem>.diff.html` when that page is in `out_dir`.
pub fn write_gallery(out_dir: &Path, rows: &[(&Value, String)]) -> Result<()> {
    let num = |v: &Value| v.as_f64().map(|_| js_display(v)).unwrap_or_default();
    let text = |v: &Value| esc_html(v.as_str().unwrap_or_default());
    let ok = |r: &Value| r["pass"] == Value::Bool(true);
    let failed = rows.iter().filter(|(r, _)| !ok(r)).count();
    let body: String = rows
        .iter()
        .map(|(r, stem)| {
            let page = format!("{stem}.diff.html");
            let link = if out_dir.join(&page).is_file() {
                format!("<a href=\"{}\">diff</a>", url_segment(&page))
            } else {
                String::new()
            };
            let m = &r["metrics"];
            format!(
                "<tr class=\"{cls}\"><td>{id}</td><td>{res}</td><td>{s}</td><td>{c}</td><td>{e}</td><td>{link}</td><td>{note}</td></tr>",
                cls = if ok(r) { "pass" } else { "fail" },
                id = text(&r["id"]),
                res = if ok(r) { "PASS" } else { "FAIL" },
                s = num(&m["ssim"]),
                c = num(&m["changedCellsPct"]),
                e = num(&m["edgeDiffPct"]),
                note = text(&r["note"]),
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    let html = format!(
        r#"<!doctype html><meta charset=utf-8><title>pxsig check</title>
<style>body{{font-family:system-ui;margin:16px}}table{{border-collapse:collapse}}td,th{{border:1px solid #ccc;padding:4px 8px;font:13px ui-monospace,monospace}}
.pass td:nth-child(2){{color:#1b7040}}.fail td:nth-child(2){{color:#c00;font-weight:700}}</style>
<h1>pixel fingerprint check</h1><p>{n} stories · {failed} failed</p>
<table><tr><th>story</th><th>result</th><th>ssim</th><th>changed%</th><th>edge%</th><th></th><th>note</th></tr>
{body}</table>
"#,
        n = rows.len()
    );
    fs::write(out_dir.join("index.html"), html)?;
    Ok(())
}

/// The changed-pixel mask as a PNG: magenta where changed, transparent elsewhere.
pub fn write_mask(path: &Path, d: &PixelDiff) -> Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let mut px = vec![0u8; d.width * d.height * 4];
    for (i, m) in d.mask.iter().enumerate() {
        if *m != 0 {
            px[i * 4..i * 4 + 4].copy_from_slice(&[255, 0, 153, 255]);
        }
    }
    encode_png(path, d.width, d.height, &px)
}

/// Write RGBA as PNG through [`write_replacing`] (used by `trim`, which replaces each render it
/// crops, so a stopped run leaves it whole: the old image or the new one).
pub fn encode_png_replacing(path: &Path, w: usize, h: usize, rgba: &[u8]) -> Result<()> {
    let mut bytes = Vec::new();
    png_to(&mut bytes, w, h, rgba)?;
    write_replacing(path, &bytes)
}

/// Append `line` and its newline to the log at `path` in one write call, so on a local filesystem
/// a forced stop leaves the whole line or none of it (docs/platforms.md).
pub fn append_line(path: &Path, line: &str) -> Result<()> {
    let mut f = OpenOptions::new().create(true).append(true).open(path)?;
    write_line(&mut f, line)?;
    Ok(())
}

/// `line` and `\n` as one buffer, given to one `write_all` (a `writeln!` of a `Display` value
/// writes it in pieces).
pub fn write_line(w: &mut impl Write, line: &str) -> std::io::Result<()> {
    let mut buf = String::with_capacity(line.len() + 1);
    buf.push_str(line);
    buf.push('\n');
    w.write_all(buf.as_bytes())
}

#[cfg(test)]
mod tests {
    #[test]
    fn write_replacing_leaves_no_temporary_file_when_the_rename_fails() {
        use super::write_replacing;
        use std::fs;
        let d = std::env::temp_dir().join(format!("pxsig-replace-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        // A folder with a file in it where the file goes: the rename fails.
        let out = d.join("a.psig");
        fs::create_dir_all(out.join("in-the-way")).unwrap();
        assert!(write_replacing(&out, b"bytes").is_err());
        let left: Vec<_> = fs::read_dir(&d)
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(left, ["a.psig"], "{left:?}");
        write_replacing(&d.join("b.psig"), b"bytes").unwrap();
        // The next two temporary names already taken (another writer left them), counted from a
        // counter of the test's own: the third, and the files in the way stay.
        let seq = std::sync::atomic::AtomicU64::new(0);
        let taken = |n: u64| d.join(format!("c.tmp{}-{n}", std::process::id()));
        for n in 0..2 {
            fs::write(taken(n), b"not ours").unwrap();
        }
        super::write_replacing_with(&d.join("c.psig"), b"ours", &seq).unwrap();
        assert_eq!(fs::read(d.join("c.psig")).unwrap(), b"ours");
        for n in 0..2 {
            assert_eq!(fs::read(taken(n)).unwrap(), b"not ours");
        }
        assert_eq!(seq.load(std::sync::atomic::Ordering::Relaxed), 3);
        assert!(!taken(2).exists());
        // Every name it tries taken: an error, and no file written.
        let seq = std::sync::atomic::AtomicU64::new(0);
        let busy = |n: u64| d.join(format!("e.tmp{}-{n}", std::process::id()));
        for n in 0..9 {
            fs::write(busy(n), b"not ours").unwrap();
        }
        assert!(super::write_replacing_with(&d.join("e.psig"), b"ours", &seq).is_err());
        assert!(!d.join("e.psig").exists());
        assert_eq!(fs::read(d.join("b.psig")).unwrap(), b"bytes");
        let _ = fs::remove_dir_all(&d);
    }

    use super::{to_slash, write_line};
    use std::path::Path;

    /// Counts the `write` calls it gets, and takes every byte each time.
    struct Calls(Vec<Vec<u8>>);
    impl std::io::Write for Calls {
        fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
            self.0.push(b.to_vec());
            Ok(b.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn a_log_line_is_one_write() {
        let line = serde_json::json!({ "at": "t", "rows": { "a": [1, 0.99, 0, 0] } }).to_string();
        let mut w = Calls(Vec::new());
        write_line(&mut w, &line).unwrap();
        assert_eq!(w.0, vec![format!("{line}\n").into_bytes()]);
        // What it replaces: `writeln!` of the JSON value reaches the writer in many pieces.
        let mut pieces = Calls(Vec::new());
        let v: serde_json::Value = serde_json::from_str(&line).unwrap();
        std::io::Write::write_fmt(&mut pieces, format_args!("{v}\n")).unwrap();
        assert!(pieces.0.len() > 1, "{}", pieces.0.len());
    }

    #[test]
    fn printed_paths_use_forward_slashes() {
        assert_eq!(to_slash(Path::new("src/a/b.tsx")), "src/a/b.tsx");
        #[cfg(windows)]
        assert_eq!(
            to_slash(&Path::new("src").join("a").join("b.tsx")),
            "src/a/b.tsx"
        );
    }
}
