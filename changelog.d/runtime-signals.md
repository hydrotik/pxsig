### Breaking changes

- **`check --update` writes no baseline from a render whose page had a runtime error.** The
  render is named (`not written: <id>: runtime error: …`) and the run exits 1; the other renders
  are written. With `enforcement.gates.runtime` set to `"off"` for the run, such renders are
  written as before.
  To update: fix the error and run `check --update` again, or set `enforcement.gates.runtime` to
  `"off"` in `pxsig.config.json` ([configuration.md](../docs/configuration.md#enforcement)) to
  write it anyway.

### Behaviour changes

- **A story whose page throws or logs `console.error` while it renders fails the check.** An
  uncaught exception, an unhandled promise rejection or a `console.error` on a story's page fails
  the new `runtime` gate (exit 1, `enforce` by default), even when the pixels pass. The React
  development warnings listed in spec.md (a missing `key`, an invalid prop, an `act` warning and
  the others) are recorded as warnings; any other `console.error` still fails.
  To update: fix the errors the check lists (`RUNTIME` lines, `runtime` in `check.json`), or set
  `enforcement.gates.runtime` to `"warn"` or `"off"` in `pxsig.config.json`
  ([configuration.md](../docs/configuration.md#enforcement)) while you do.

### Added

- **Runtime signals for every capture.** Each checked row records what its page said while the story
  rendered ([spec.md](../docs/spec.md#runtime-signals)): `runtime.errors` (exceptions, rejections,
  `console.error`) and `runtime.warnings` (`console.warn` and React's development warnings), the
  first 10 of each as their first lines with text, with the home and workspace folders written `~`
  and `<workspace>`, URLs, absolute paths and local hosts reduced, and terminal escape sequences,
  other control characters and bidirectional controls removed, as spec.md says, plus `longTasks`
  (main-thread tasks over 50 ms from the story's render on, not the page's boot) and `unread` (the
  page's messages could not be read). Warnings, long tasks and `unread` are alerts that never fail.
  The check's summary line counts them, `summary.runtimeErrors` and `summary.runtimeWarnings` count
  the entries, `summary.runtimeGate` records the gate the check ran with (through a running server
  too, which records a gate weaker than its own only when a person sent it), summary.md lists them
  below its table, junit.xml fails an entry with an error and puts warnings in its `system-out`,
  MCP's `pxsig_entry` returns `runtime` and `pxsig_status` the counts, and the dashboard's inspector
  lists them in a Runtime section.
