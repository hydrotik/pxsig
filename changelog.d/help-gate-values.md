### Behaviour changes

- **check.json records the gate for Help.** `check.json`'s `manifest` records `detail: false` when
  the project's `detail` is `false` (absent otherwise). A server check of every entry
  (`pxsig check --full` with no narrowing flag or `pxsig check --all` handed to the server, the MCP
  `pxsig_check` with `all`, or any server re-check that covers every entry) now records
  `manifest.gate` and `manifest.detail` from the project, as `pxsig check` does, keeping the other
  `manifest` keys; a re-check of some entries leaves them ([server.md](../docs/server.md)). A
  `check.json` the server creates now also has `manifest`'s `grid`, `modes` and `defaultMode`.
  Before, the server left `manifest` as it was, or wrote none.
  To update: nothing to do; a reader of `check.json` that ignores unknown keys is unaffected.

### Fixed

- **Help › Gate shows the project's gate.** The whole-image rule fell back to `minCells` 2 and
  `threshold` 32 when the report recorded no gate, which are not pxsig's defaults (`minCells` 3,
  `threshold` 24); the detail channel's values were fixed text, and `maxEdgePct` was never shown.
  The section now shows the project's gate as the last check recorded it (the `PXSIG_*` gate
  variables, the binary's gate flags and a story's own gate can override it for a run or a
  story): SSIM, the share of cells that differ by more than the threshold, `maxEdgePct` when set,
  the cell-count clause (left out when `minCells` is `0`), the detail rule's `minTiles`,
  `blockDelta` and `energyDelta`, and the color rule's clauses (each left out when its `minArea`
  or `minCells` is `0`), each value missing from the report taken from the built-in defaults
  ([configuration.md](../docs/configuration.md#gate)). The detail rule reads "Off" when the
  gate's `detail` is `false`, which wins: no detail is then checked at all. Otherwise it reads
  "Off for new baselines" when the project's `detail` is `false`: no detail channel is written
  into new baselines, while baselines that already carry one are still checked.
