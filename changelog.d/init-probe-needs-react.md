### Added

- **`pxsig init` asks to turn React on for the performance probe.** With `react: false` (or `"off"`)
  in `pxsig.config.json`, the probe does not run. A person's yes to it, given with `pxsig init --set
  perf.probe=yes` or `--answers` at a terminal (without `--yes`), asks next "perf.probe needs React
  analysis, which is off. Turn it on?" (init does not ask about the probe itself on such a config,
  which already answers it). Yes writes `react: true` and `perf.probe: true`; no, or Enter, writes
  neither. Only a person turns React on: an agent's `perf.probe=yes` on such a config is refused
  with the command the person runs. A workspace's `defaults.react` and `PXSIG_REACT=off` are not
  read by init ([cli.md](../docs/cli.md#pxsig-init-dir)).
