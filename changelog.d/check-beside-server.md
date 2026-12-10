### Breaking changes

- **`pxsig check --full` beside the server refuses what the server's check would drop.** When the
  pxsig server holds the store, the full check hands the run to it, and that run used to drop,
  without a word: `--out`, `--sarif`, `--no-a11y`, `--retries`, `--concurrency`, `--link-base`, the
  configuration flags (`--storybook-url`, `--storybook-static`, `--storybook-config`, `--grid`,
  `--min-cell-px`, `--settle-ms`, `--browser`, `--no-text`), strict env (`--strict-env`,
  `env.strict`, `PXSIG_STRICT_ENV`), whose refusal never ran, and the gate variables
  `PXSIG_THRESHOLD`, `PXSIG_MIN_SSIM`, `PXSIG_MAX_CHANGED_PCT`, `PXSIG_MAX_EDGE_PCT` and
  `PXSIG_MIN_CELLS` when set to a value the engine reads (one it ignores, such as `lots`, is ignored
  here too), which the server's engine reads from its own environment, not this one. Each now
  refuses (exit 2, nothing queued), as `--update` and `--suite` already did, and, `--update`,
  `--suite` and `--no-server` aside (each named alone, as before), every refusal is named at once,
  each with what to do, for example `<the server>: --sarif, PXSIG_THRESHOLD cannot run beside it.
  Run without --sarif; unset PXSIG_THRESHOLD, or stop the server and run again.` With the env gate
  on warn, strict env is a note instead (`[check] env (warn mode): … is not applied beside the
  server`), as it would be a warning without a server. `PXSIG_STORYBOOK_URL`, `PXSIG_GRID`,
  `PXSIG_BROWSER_WS` and `PXSIG_PLAYWRIGHT` set in the environment, and `PXSIG_TEXT=off`, are named
  in a note (`[check] not applied beside the server: …`): the server renders with the configuration
  it started with. So is React off from `--no-react` or `PXSIG_REACT=off`: the server's render
  counting follows its own configuration, and with `--since` or `--changed` only that comparison's
  compiler analysis is turned off ([cli.md](../docs/cli.md#pxsig-check---full)).
  To update: a script that passes these flags with the server running stops the server first, or
  drops the flags; with `env.strict`, `PXSIG_STRICT_ENV` or a gate variable the engine reads set,
  run the full check with the server stopped, or unset it.

### Behaviour changes

- **The quick check says what the server does not apply.** When the quick check (`pxsig check
  <ids>`, `pxsig_check`) falls back to the full check while the server holds the store (the server
  did not answer where it looked), the run is handed over as before, and its log says what is not
  applied there, before the hand-off and again after the result lines, so the log's last lines
  (`log`) hold it: strict env from `env.strict` or `PXSIG_STRICT_ENV` (`[check] env: …` or, with the
  env gate on warn, `[check] env (warn mode): … is not applied beside the server`), the gate
  variables, React off from `PXSIG_REACT=off`, and `PXSIG_STORYBOOK_URL`, `PXSIG_GRID`,
  `PXSIG_BROWSER_WS`, `PXSIG_PLAYWRIGHT` or `PXSIG_TEXT=off` when set (`[check] not applied beside
  the server: …`). A repair's re-check hands over the same way, but its log is not shown. Only this
  fallback reports them: when the server answers where the quick check looks, the check is posted to
  it directly, with no such lines.
  To update: nothing to do: the run is handed over as before, and only its log says more.

### Fixed

- **The quick check (`pxsig check <story id>`, `pxsig_check`) through the server checks every mode
  of a story id.** It used to queue only the entry whose id is the story id (the default mode); a
  story id now goes to the server as a story, as it does without a server. An entry id of another
  mode still checks that one entry. A name the manifest does not have yet registers its story, and
  through the server every mode of it is checked.
- **Stories the CLI's quick check registers through the server are logged as `cli`.** They were
  logged as `mcp`; `pxsig_check` still logs `mcp`. When the server does not answer where the quick
  check looks and the full check runs it instead, a story registered then is logged as `check`,
  as before.
- **A full check and the tools that trace edited files no longer overwrite the server's run
  manifest.** `pxsig check --full` wrote `reports/.run/manifest.json` with its own flags and
  environment before it took the store lock or handed the run over, so beside the server it replaced
  the file the server's engine reads (for checks, `affected`, React analysis and gate reports), even
  when it then refused; `pxsig_affected` and the tools that trace edited files (`pxsig_check` with
  `changed_files` or `since`, `pxsig_stale`, `pxsig_status`, `pxsig a11y --prune` and `pxsig_a11y`
  with `prune_plan`, and the CLI commands that run them) wrote it without the lock too. While
  another live process holds the lock, they now write it to a temporary folder instead, removed when
  they finish (a check also on a signal); a full check that takes the lock after all writes it to
  `.run/` then and runs on that.
- **`check --update` counts an entry as written only when the engine wrote it.** An entry its run
  manifest lacked was skipped by the engine without a word, yet logged as approved (the step said
  `Wrote 0 baselines` and the run exited 0); such an entry is now named `<id>: not written` and the
  run exits 2.
