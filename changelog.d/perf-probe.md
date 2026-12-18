### Behaviour changes

- **The React probe is on by default: every render also writes its performance record and counts
  React renders.** Each render writes `<id>.perf.json` beside its PNG, in the store's git-ignored
  renders folder, and each check row has `perf` and `renders` (`renders` was off by default). On
  a Storybook with React, every `pxsig check` now prints the `[check] renders:` line, check.json's
  summary has `renderAlerts`, each history.ndjson line has `react.renderAlerts`, and the dashboard
  shows its React card and section; a story React was still committing at capture counts as a
  React alert there. A page with no React gets no `renders` and no `perf` unless counting is asked
  for (`perf.probe` or `react.renders` set to `true`, or Measure renders), so a project without
  React sees none of this, in the terminal, the reports or the dashboard. The image does not
  change, and neither do the exit code, the gates or the baselines.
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
- **`pxsig init` asks "Performance probe".** Its default is the probe as a run reads it: no under
  `react: false` or `react.renders: false`. Turning it off is a person's answer only while it is
  on; yes on a config with `react.renders: false` also removes that key, which would keep the probe
  off ([cli.md](../docs/cli.md#pxsig-init-dir)).
