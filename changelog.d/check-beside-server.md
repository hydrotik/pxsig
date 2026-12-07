### Behaviour changes

- **`pxsig check --full` beside the server refuses what the server's check would drop.** When the
  pxsig server holds the store, the full check hands the run to it. It used to drop `--out`,
  `--sarif`, `--no-a11y`, `--retries`, `--concurrency` and `--link-base` without a word, and it
  skipped strict env (`--strict-env`, `env.strict`, `PXSIG_STRICT_ENV`), whose refusal never ran.
  Each of these now refuses (exit 2, nothing queued), as `--update` and `--suite` already did:
  `<the server>: --sarif cannot run beside it. Run without it, or stop the server and run again.`
  ([cli.md](../docs/cli.md#pxsig-check---full)).
  To update: a script that passes these flags with the server running stops the server first, or
  drops the flags; with `env.strict` or `PXSIG_STRICT_ENV` set, run the full check with the server
  stopped.

### Fixed

- **The quick `pxsig check <story id>` through the server checks every mode of the story.** It
  used to queue only the entry whose id is the story id (the default mode); a story id now goes to
  the server as a story, as it does without a server. An entry id of another mode still checks
  that one entry.
- **Stories the CLI's quick check registers through the server are logged as `cli`.** They were
  logged as `mcp`; `pxsig_check` still logs `mcp`.
