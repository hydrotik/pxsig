use super::changes::parse_name_status;
use super::*;

#[test]
fn globs() {
    assert!(glob_match("docs/**", "docs/a/b.md"));
    assert!(glob_match("docs/", "docs/a.md"));
    assert!(glob_match("**/*.md", "README.md"));
    assert!(glob_match("**/*.md", "src/a/B.llm-context.md"));
    assert!(!glob_match("*.md", "src/a.md"));
    assert!(glob_match("*.png", "logo.png"));
    assert!(glob_match("packages/{a,b}/**", "packages/b/x.ts"));
    assert!(!glob_match("packages/{a,b}/**", "packages/c/x.ts"));
    assert!(glob_match(
        "**/{jest,tsdown}.config.*",
        "packages/x/jest.config.cjs"
    ));
    assert!(glob_match("a?c", "abc"));
    assert!(!glob_match("a?c", "a/c"));
    assert!(glob_match("$repo/other/**", "$repo/other/x"));
    assert!(!glob_match("other/**", "$repo/other/x"));
}

#[test]
fn name_status_keeps_both_sides_of_a_rename() {
    let mut out = Vec::new();
    parse_name_status(
        b"R100\0ws/src/a.ts\0ws/src/b.ts\0M\0ws/src/c.ts\0A\0top.txt\0",
        "ws/",
        &mut out,
    );
    let got: Vec<(String, char, Option<String>)> = out
        .into_iter()
        .map(|c| (c.path, c.status, c.from))
        .collect();
    assert_eq!(
        got,
        vec![
            ("src/b.ts".into(), 'R', Some("src/a.ts".into())),
            ("src/a.ts".into(), 'D', None),
            ("src/c.ts".into(), 'M', None),
            ("$repo/top.txt".into(), 'A', None),
        ]
    );
}

#[test]
fn record_diffs() {
    let RecordDiff::Ids { ids, .. } =
        diff_a11y(r#"{"a":["x"],"b":[]}"#, r#"{"a":["x","y"],"c":[]}"#)
    else {
        panic!()
    };
    assert_eq!(ids, vec!["a", "b", "c"]);
    assert!(matches!(diff_a11y("{", "{}"), RecordDiff::All(_)));
    let RecordDiff::Ids { ids, removed } = diff_manifest(
        r#"{"stories":[{"id":"a","sig":"1"},{"id":"b"}]}"#,
        r#"{"stories":[{"id":"a","sig":"2"},{"id":"c"}]}"#,
    ) else {
        panic!()
    };
    assert_eq!(
        (ids, removed),
        (
            vec!["a".to_string(), "c".to_string()],
            vec!["b".to_string()]
        )
    );
    assert!(matches!(
        diff_manifest(r#"{"grid":1,"stories":[]}"#, r#"{"grid":2,"stories":[]}"#),
        RecordDiff::All(_)
    ));
    let RecordDiff::Ids { ids, .. } = diff_log(
        "{\"id\":\"a\"}\n",
        "{\"id\":\"a\"}\n{\"id\":\"b\"}\n{\"id\":\"b\"}\n",
        "approvals.ndjson",
    ) else {
        panic!()
    };
    assert_eq!(ids, vec!["b"]);
    assert!(matches!(
        diff_log("{\"id\":\"a\"}\n", "{\"id\":\"z\"}\n", "approvals.ndjson"),
        RecordDiff::All(_)
    ));
    assert!(matches!(
        diff_log("", "not json\n", "approvals.ndjson"),
        RecordDiff::All(_)
    ));
}

#[cfg(unix)]
#[test]
fn the_walk_ends_on_a_link_loop_and_lists_a_linked_folder_under_both_names() {
    let d = super::test_support::tmp("walk-loop");
    super::test_support::write(&d, "src/a.ts", "");
    super::test_support::write(&d, "src/real/x.ts", "");
    std::os::unix::fs::symlink(".", d.join("src/l1")).unwrap();
    std::os::unix::fs::symlink(".", d.join("src/l2")).unwrap();
    std::os::unix::fs::symlink("real", d.join("src/link")).unwrap();
    let mut files = Vec::new();
    super::paths::walk(&d.join("src"), &mut files);
    files.sort();
    let src = d.join("src");
    assert_eq!(
        files,
        vec![
            src.join("a.ts"),
            src.join("link/x.ts"),
            src.join("real/x.ts")
        ]
    );
    let _ = std::fs::remove_dir_all(&d);
}

#[cfg(unix)]
#[test]
fn the_walk_lists_a_folder_under_at_most_four_names_on_a_ladder_of_links() {
    // l0 … l20, each with x.ts and two links (`a`, `b`) to the next: 2^20 names for l20.
    let d = super::test_support::tmp("walk-ladder");
    for k in 0..=20 {
        super::test_support::write(&d, &format!("l{k}/x.ts"), "");
        if k < 20 {
            for link in ["a", "b"] {
                let next = format!("../l{}", k + 1);
                std::os::unix::fs::symlink(next, d.join(format!("l{k}/{link}"))).unwrap();
            }
        }
    }
    let mut files = Vec::new();
    super::paths::walk(&d.join("l0"), &mut files);
    // l0 under one name, l1 under two, l2 to l20 under four each.
    assert_eq!(files.len(), 1 + 2 + 4 * 19);
    let _ = std::fs::remove_dir_all(&d);
}

#[cfg(unix)]
#[test]
fn a_folder_reached_by_more_than_four_names_is_listed_under_the_first_four_in_name_order() {
    let d = super::test_support::tmp("walk-names");
    super::test_support::write(&d, "src/real/x.ts", "");
    for link in ["e", "c", "a", "d", "b"] {
        std::os::unix::fs::symlink("real", d.join(format!("src/{link}"))).unwrap();
    }
    let mut files = Vec::new();
    super::paths::walk(&d.join("src"), &mut files);
    let src = d.join("src");
    assert_eq!(
        files,
        ["a", "b", "c", "d"]
            .map(|n| src.join(n).join("x.ts"))
            .to_vec()
    );
    let _ = std::fs::remove_dir_all(&d);
}
