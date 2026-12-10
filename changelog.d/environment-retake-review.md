### Behaviour changes

- **`pxsig check --update --kind environment` writes only what passes, and keeps its review.** It
  used to write renders without comparing them, with `environment` only a label on the log line.
  It now compares first (no retries) and writes only the entries that pass the gate with a
  baseline from a different environment. It keeps, and counts, the passing entries whose
  baseline's environment is the same or differs only in minor fields (such as the pxsig, engine,
  Node, Playwright or axe version, the browser version past its major number, the OS release or
  the container image). It names each other entry with why (`not re-taken: <id>: fails the gate`,
  `new: no baseline to re-take`, `did not render or could not be compared`, `its masks changed`,
  `its masks are blocked`) and exits 1 when it refused any (2 when a render or a write failed). The comparison is
  logged in `reports/history.ndjson` like any check's. Each line it writes carries `passed: true`:
  a baseline it writes over a reviewed one keeps that review, so `pxsig doctor` no longer counts it
  under `unreviewed-new`; one written over an unreviewed baseline stays unreviewed
  ([integrity.md](../docs/integrity.md#unreviewed-baselines)). `--allow-masks` has no effect with
  it. `--update` without `--kind environment` is unchanged.
  To update: approve the changed entries in the dashboard first; the re-take then writes the ones
  that pass. An entry it names as not re-taken needs a decision in the dashboard. Baselines
  re-taken before 0.7.8 stay unreviewed (their lines cannot show they passed): review them from the
  "Unreviewed" tile in the dashboard's Coverage view.
