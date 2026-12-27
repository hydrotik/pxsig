### Behaviour changes

- **A story whose page throws while it renders fails the check.** An uncaught exception, an
  unhandled promise rejection or a `console.error` on a story's page, from its load (or story
  switch) to the end of its capture, fails the new `runtime` gate (exit 1), even when the pixels
  pass; `check --update` writes no baseline from that render. React's development warnings that
  it logs with `console.error` count as errors.
  To update: fix the errors the check lists (`RUNTIME` lines, `runtime` in `check.json`), or set
  `enforcement.gates.runtime` to `"warn"` or `"off"` in `pxsig.config.json`
  ([configuration.md](../docs/configuration.md#enforcement)) while you do.

### Added

- **Runtime signals for every capture.** Each checked row records what its page said while the
  story rendered ([spec.md](../docs/spec.md#runtime-signals)): `runtime.errors` (exceptions,
  rejections, `console.error`) and `runtime.warnings` (`console.warn`), the first 10 of each as
  first lines with URLs and paths cut to their last segment, plus `longTasks` (main-thread tasks
  over 50 ms). Warnings and long tasks are alerts that never fail. The check's summary line counts
  them, `summary.runtimeErrors` and `summary.runtimeWarnings` count the entries, MCP's
  `pxsig_entry` returns `runtime` and `pxsig_status` the counts, and the dashboard's inspector
  lists them in a Runtime section.
