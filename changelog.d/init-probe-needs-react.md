### Added

- **`pxsig init` asks to turn React on for the performance probe.** On a config with
  `react: false` (or `"off"`), the probe does not run, so a yes to "Performance probe" asks next
  "perf.probe needs React analysis, which is off. Turn it on?". Yes writes `react: true` and
  `perf.probe: true`; no, or Enter, writes neither. Only a person turns React on: an agent's
  `perf.probe=yes` on such a config is refused with the command the person runs
  ([cli.md](../docs/cli.md#pxsig-init-dir)).
