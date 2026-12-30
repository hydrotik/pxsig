//! Runtime signals in `summary.md` and `junit.xml`: what each story's page said while it rendered
//! (a row's `runtime`, docs/spec.md "Runtime signals"). An error fails the check's `runtime` gate,
//! so summary.md never reads "no changes" over one and junit.xml has a failure for it; warnings
//! and long tasks are alerts: a collapsed list, and `system-out`.

use crate::report::{code_md, esc_md, esc_xml};
use serde_json::Value;

/// A row's errors and warnings, the ones listed and the ones only counted (every long task is one
/// warning, and so is a page whose messages could not be read); nothing for a skipped row. The
/// rule of packages/pxsig/src/lib/runtime.mjs `rowRuntimeCounts` and the dashboard's
/// `runtimeCounts`: all three are tested on packages/pxsig/test/fixtures/runtime-counts.json.
pub fn counts(r: &Value) -> (u64, u64) {
    if r["skipped"] == Value::Bool(true) {
        return (0, 0);
    }
    let rt = &r["runtime"];
    let len = |k: &str| rt[k].as_array().map_or(0, |a| a.len() as u64);
    let more = |k: &str| rt["more"][k].as_u64().unwrap_or(0);
    (
        len("errors") + more("errors"),
        len("warnings")
            + more("warnings")
            + rt["longTasks"]["count"].as_u64().unwrap_or(0)
            + u64::from(rt["unread"] == Value::Bool(true)),
    )
}

/// The runtime gate's setting: `summary.runtimeGate` (the check writes it beside the counts),
/// else the enforcement block's, else `enforce`, its default.
pub fn gate(v: &Value) -> &str {
    v["summary"]["runtimeGate"]
        .as_str()
        .or_else(|| v["enforcement"]["gates"]["runtime"].as_str())
        .unwrap_or("enforce")
}

/// The first error's message, `(+n more)` after it when there are others.
pub fn first_error(r: &Value) -> String {
    let (errors, _) = counts(r);
    let first = r["runtime"]["errors"][0]["message"]
        .as_str()
        .unwrap_or("error");
    if errors > 1 {
        format!("{first} (+{} more)", errors - 1)
    } else {
        first.to_string()
    }
}

/// `summary.md`'s runtime part, below the table: the entries with errors (the first 30, each with
/// its first error), then the entries with warnings only in a collapsed list. Empty when no
/// checked row has either.
pub fn section(rows: &[&Value], v: &Value) -> String {
    let errored: Vec<&&Value> = rows.iter().filter(|r| counts(r).0 > 0).collect();
    let warned: Vec<&&Value> = rows
        .iter()
        .filter(|r| {
            let (e, w) = counts(r);
            e == 0 && w > 0
        })
        .collect();
    let mut out = String::new();
    if !errored.is_empty() {
        let head = match gate(v) {
            "off" => "Runtime errors (the runtime gate is off: not failing)",
            "warn" => "Runtime errors (the runtime gate is on warn)",
            _ => "Runtime errors (they fail the check)",
        };
        out.push_str(&format!("\n### ❌ {head}\n"));
        for r in errored.iter().take(30) {
            out.push_str(&format!(
                "- {}: {}\n",
                code_md(r["id"].as_str().unwrap_or("")),
                esc_md(&first_error(r))
            ));
        }
        if errored.len() > 30 {
            out.push_str(&format!("\n…and {} more.\n", errored.len() - 30));
        }
    }
    if !warned.is_empty() {
        out.push_str(&format!(
            "\n<details><summary>Runtime warnings (alerts, not blocking): {} entr{}</summary>\n\n",
            warned.len(),
            if warned.len() == 1 { "y" } else { "ies" }
        ));
        for r in warned.iter().take(30) {
            out.push_str(&format!(
                "- {}: {}\n",
                code_md(r["id"].as_str().unwrap_or("")),
                esc_md(&warning_text(r))
            ));
        }
        out.push_str("\n</details>\n");
    }
    out
}

/// Whether a row fails the runtime gate: an error on its page, and the gate not off.
pub fn fails(r: &Value, v: &Value) -> bool {
    gate(v) != "off" && counts(r).0 > 0
}

/// junit.xml's suite property for the runtime gate on warn (failures stay failures).
pub fn junit_property(v: &Value) -> &'static str {
    if gate(v) == "warn" {
        "<property name=\"pxsig.enforcement.runtime\" value=\"warn\"/>"
    } else {
        ""
    }
}

/// junit.xml's failure for an entry whose pixels passed and whose page had an error; empty
/// otherwise.
pub fn junit_failure(r: &Value, v: &Value) -> String {
    if !fails(r, v) {
        return String::new();
    }
    let first = esc_xml(&first_error(r));
    format!("<failure message=\"runtime error: {first}\">{first}</failure>")
}

/// A testcase's `system-out`: `extra` (the flaky note), the errors when they are not its failure
/// (an entry that failed on its pixels, or the gate off), and the warnings; empty when none.
pub fn system_out(r: &Value, v: &Value, failed: bool, extra: &str) -> String {
    let (errors, warnings) = counts(r);
    let mut lines: Vec<String> = Vec::new();
    if !extra.is_empty() {
        lines.push(extra.to_string());
    }
    if errors > 0 && (failed || !fails(r, v)) {
        let off = if fails(r, v) {
            ""
        } else {
            " (the runtime gate is off)"
        };
        lines.push(format!("runtime errors{off}: {}", first_error(r)));
    }
    if warnings > 0 {
        lines.push(format!("runtime warnings: {}", warning_text(r)));
    }
    if lines.is_empty() {
        return String::new();
    }
    format!("<system-out>{}</system-out>", esc_xml(&lines.join("\n")))
}

/// A row's warnings in one line: the first `console.warn`, the long tasks, and a page not read.
pub fn warning_text(r: &Value) -> String {
    let rt = &r["runtime"];
    let mut parts: Vec<String> = Vec::new();
    let n = rt["warnings"].as_array().map_or(0, Vec::len) as u64
        + rt["more"]["warnings"].as_u64().unwrap_or(0);
    if let Some(m) = rt["warnings"][0]["message"].as_str() {
        parts.push(if n > 1 {
            format!("{m} (+{} more)", n - 1)
        } else {
            m.to_string()
        });
    }
    if let Some(c) = rt["longTasks"]["count"].as_u64().filter(|c| *c > 0) {
        parts.push(format!(
            "{c} task{} over 50 ms, the longest {} ms",
            if c == 1 { "" } else { "s" },
            rt["longTasks"]["longestMs"].as_u64().unwrap_or(0)
        ));
    }
    if rt["unread"] == Value::Bool(true) {
        parts.push("messages could not be read from the page".to_string());
    }
    parts.join(" · ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::report::{junit, markdown};
    use serde_json::json;

    fn v(gate: Option<&str>) -> Value {
        let mut v = json!({ "rows": [
            { "id": "a", "mode": "dark", "pass": true,
              "runtime": { "errors": [{ "source": "exception", "message": "TypeError: <x> is undefined" }],
                           "warnings": [], "more": { "errors": 1, "warnings": 0 } } },
            { "id": "b", "mode": "dark", "pass": true,
              "runtime": { "errors": [], "warnings": [{ "source": "console", "message": "deprecated" }],
                           "longTasks": { "count": 2, "longestMs": 140 } } },
            { "id": "c", "mode": "dark", "pass": true },
            { "id": "d", "skipped": true, "pass": true,
              "runtime": { "errors": [{ "source": "console", "message": "old" }], "warnings": [] } },
            { "id": "e", "mode": "dark", "pass": true,
              "runtime": { "errors": [], "warnings": [], "unread": true } }
        ] });
        if let Some(g) = gate {
            v["summary"] = json!({ "runtimeGate": g });
        }
        v
    }

    #[test]
    fn counts_follow_the_check() {
        let v = v(None);
        let rs = v["rows"].as_array().unwrap();
        assert_eq!(counts(&rs[0]), (2, 0));
        assert_eq!(counts(&rs[1]), (0, 3));
        assert_eq!(counts(&rs[2]), (0, 0));
        assert_eq!(counts(&rs[3]), (0, 0), "a skipped row counts for nothing");
        assert_eq!(counts(&rs[4]), (0, 1), "a page not read is one warning");
        assert_eq!(first_error(&rs[0]), "TypeError: <x> is undefined (+1 more)");
    }

    #[test]
    fn counts_follow_the_shared_fixture() {
        // The rows Node's `rowRuntimeCounts` is tested on too, with what each counts.
        let file = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../packages/pxsig/test/fixtures/runtime-counts.json");
        let v: Value = serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap();
        let cases = v["cases"].as_array().unwrap();
        assert!(cases.len() >= 6);
        for c in cases {
            let want = (
                c["counts"][0].as_u64().unwrap(),
                c["counts"][1].as_u64().unwrap(),
            );
            assert_eq!(counts(&c["row"]), want, "{}", c["why"]);
        }
    }

    #[test]
    fn summary_md_never_reads_no_changes_over_a_runtime_error() {
        let md = markdown(&v(None), None);
        assert!(
            md.starts_with("### ❌ pxsig: runtime errors need a fix"),
            "{md}"
        );
        assert!(
            md.contains(
                "\n### ❌ Runtime errors (they fail the check)\n- `a`: TypeError: &lt;x&gt; is undefined (+1 more)\n"
            ),
            "{md}"
        );
        assert!(md.contains("<details><summary>Runtime warnings (alerts, not blocking): 2 entries</summary>\n\n- `b`: deprecated · 2 tasks over 50 ms, the longest 140 ms\n- `e`: messages could not be read from the page\n"), "{md}");
        assert!(!md.contains("`d`"), "{md}");
        // The gate off: listed, the head as the pixels say.
        let off = markdown(&v(Some("off")), None);
        assert!(off.starts_with("### ✅ pxsig: no visual changes"), "{off}");
        assert!(off.contains("Runtime errors (the runtime gate is off: not failing)"));
        // No runtime anywhere: nothing.
        let quiet = markdown(&json!({ "rows": [{ "id": "c", "pass": true }] }), None);
        assert!(!quiet.contains("Runtime"), "{quiet}");
    }

    #[test]
    fn junit_fails_an_entry_with_an_error_and_says_its_warnings() {
        let x = junit(&v(None));
        assert!(x.contains("failures=\"1\""), "{x}");
        assert!(x.contains("<testcase classname=\"dark\" name=\"a\"><failure message=\"runtime error: TypeError: &lt;x&gt; is undefined (+1 more)\">"), "{x}");
        assert!(x.contains("<testcase classname=\"dark\" name=\"b\"><system-out>runtime warnings: deprecated · 2 tasks over 50 ms, the longest 140 ms</system-out></testcase>"), "{x}");
        assert!(
            x.contains("<testcase classname=\"dark\" name=\"c\"></testcase>"),
            "{x}"
        );
        assert!(x.contains("<testcase classname=\"dark\" name=\"e\"><system-out>runtime warnings: messages could not be read from the page</system-out>"), "{x}");
        let off = junit(&v(Some("off")));
        assert!(off.contains("failures=\"0\""), "{off}");
        assert!(
            off.contains("<system-out>runtime errors (the runtime gate is off): TypeError"),
            "{off}"
        );
        // A control character in a message (an ESC from a coloured error) leaves it well-formed.
        let esc = json!({ "rows": [{ "id": "a", "pass": true, "runtime": {
            "errors": [{ "source": "console", "message": "\u{1b}[31mTypeError\u{1b}[0m: x" }],
            "warnings": [] } }] });
        let x = junit(&esc);
        assert!(
            !x.chars()
                .any(|c| c.is_control() && !matches!(c, '\t' | '\n' | '\r')),
            "{x:?}"
        );
        assert!(
            x.contains("<failure message=\"runtime error: [31mTypeError[0m: x\">"),
            "{x}"
        );
        let warn = junit(&v(Some("warn")));
        assert!(
            warn.contains("<property name=\"pxsig.enforcement.runtime\" value=\"warn\"/>")
                && warn.contains("<failure message=\"runtime error"),
            "{warn}"
        );
    }
}
