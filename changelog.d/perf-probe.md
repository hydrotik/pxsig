### Behaviour changes

- **With render counting on, each render also writes its performance record.** With
  `react.renders` (or the dashboard's Measure renders), the React probe runs beside the counts: each
  render writes `<id>.perf.json` beside its PNG, in the store's git-ignored renders folder, and its
  check row has `perf`. The image and `renders` are as before.
  To update: nothing to do; the record is information only and never changes an exit code, a gate
  or a baseline.

### Added

- **The React probe, `perf.probe`.** During the render pxsig takes the screenshot from (no
  separate pass), it records each commit with its time, every component that rendered and why (a
  prop, by name, never its value; state; another hook; a context; or its parent), the ones
  unmounted, and a span per render with React's own times in development builds, in
  `<id>.perf.json` ([spec](../docs/spec.md#performance-record)). Each check row gets `perf`: the
  exact counts at mount and in the interaction, the unmounts, and React's render time per phase.
  Off by default; `perf.probe: true` turns it on, and render counting with it (`react.renders` is
  its older name). Off with every React feature (`react: false`, `--no-react`, `PXSIG_REACT=off`)
  ([configuration](../docs/configuration.md#perf)).
