### Behaviour changes

- **The React probe is on by default: every render also writes its performance record and counts
  React renders.** Each render writes `<id>.perf.json` beside its PNG, in the store's git-ignored
  renders folder, and each check row has `perf` and `renders` (`renders` was off by default). On
  a Storybook with React, every `pxsig check` now prints the `[check] renders:` line, check.json's
  summary has `renderAlerts`, and each history.ndjson line has `react.renderAlerts`; a story React
  was still committing at capture counts as a React alert there. With no React on any page, none of
  these appear and the rows have `renders: null` and `perf: null` (before, turning counting on
  printed a `no React renderer` line: it is gone). The image does not change, and neither do the
  exit code, the gates or the baselines.
  To update: nothing to do. To turn it off, set `"perf": { "probe": false }` (or
  `"react": { "renders": false }`) in pxsig.config.json.

### Added

- **The React probe, `perf.probe`.** During the render pxsig takes the screenshot from (no
  separate pass), it records each commit with its time, every component that rendered and why (a
  prop, by name, never its value; state; another hook; a context; or its parent), the ones
  unmounted (React 18 and later; unknown, never 0, on React 17), and a span per render with
  React's own times in development builds. They go in `<id>.perf.json`
  ([spec](../docs/spec.md#performance-record)). Each check row gets `perf`: the exact counts at
  mount and in the interaction, taken at the same moments as `renders`; the unmounts; and React's
  render time per phase. `react.renders` is its older name: an explicit `false` in either key turns
  both off. It is off with every React feature (`react: false`, `--no-react`, `PXSIG_REACT=off`)
  ([configuration](../docs/configuration.md#perf)).
