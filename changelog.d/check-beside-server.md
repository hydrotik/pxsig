### Breaking changes

- **`pxsig check --full` beside the server refuses what the server's check would drop.** When the
  pxsig server holds the store, the full check hands the run to it, and that run used to drop,
  without a word: `--out`, `--sarif`, `--no-a11y`, `--retries`, `--concurrency`, `--link-base`,
  the configuration flags (`--storybook-url`, `--storybook-static`, `--storybook-config`,
  `--grid`, `--min-cell-px`, `--settle-ms`, `--browser`, `--no-text`) and strict env
  (`--strict-env`, `env.strict`, `PXSIG_STRICT_ENV`), whose refusal never ran. Each now refuses
  (exit 2, nothing queued), as `--update` and `--suite` already did, for example
  `<the server>: --sarif cannot run beside it. Run without it, or stop the server and run again.`
  With the env gate on warn, strict env is a note instead (`[check] env (warn mode): … is not
  applied beside the server`), as it would be a warning without a server. `PXSIG_STORYBOOK_URL`,
  `PXSIG_GRID` and `PXSIG_BROWSER_WS` set in the environment are named in a note (`[check] not
  applied beside the server: …`): the server renders with the configuration it started with
  ([cli.md](../docs/cli.md#pxsig-check---full)).
  To update: a script that passes these flags with the server running stops the server first, or
  drops the flags; with `env.strict` or `PXSIG_STRICT_ENV` set, run the full check with the server
  stopped, or unset it.

### Fixed

- **The quick check (`pxsig check <story id>`, `pxsig_check`) through the server checks every
  mode of a story id.** It used to queue only the entry whose id is the story id (the default
  mode); a story id now goes to the server as a story, as it does without a server. An entry id of
  another mode still checks that one entry.
- **Stories the CLI's quick check registers through the server are logged as `cli`.** They were
  logged as `mcp`; `pxsig_check` still logs `mcp`. When the server does not answer where the quick
  check looks and the full check runs it instead, a story registered then is logged as `check`,
  as before.
