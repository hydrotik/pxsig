### Behaviour changes

- **`pxsig check --update --kind environment` writes only what passes, and keeps its review.** It
  used to write every render, changed or not, with `environment` only a label on the log line. It
  now compares first and writes only the entries that pass the gate with a baseline from another
  environment; it names every other one (`not re-taken: <id>: fails the gate`, `new`, `did not
  render`, `its masks changed`) and exits 1 when there are any. Each line it writes carries
  `passed: true`, and such a baseline keeps the review of the one it replaced, so `pxsig doctor`
  no longer counts it under `unreviewed-new` ([integrity.md](../docs/integrity.md#unreviewed-baselines)).
  `--update` without `--kind environment` is unchanged.
  To update: re-take for a new environment after the changed entries are approved, as before; an
  entry the re-take names as not re-taken needs a decision in the dashboard. Baselines re-taken with
  0.7.7 stay unreviewed (their lines cannot show they passed): review them in the dashboard's
  Unreviewed list.
