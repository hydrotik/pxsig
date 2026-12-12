### Added

- **Mark reviewed: clear an unreviewed baseline that passes.** A baseline no person approved
  (written by `pxsig migrate`, `approve verify --adopt`, `check --update`, an assistant or a re-take
  before 0.7.8, changed outside pxsig, or with no log line at all) could be cleared only by
  approving a change, and an entry that passes has none: the inspector disables Approve on it. On
  such an entry the inspector now says it is unreviewed and what wrote it, and shows **Mark
  reviewed** in Approve's place. It needs the dashboard link, like Approve, and logs one line in
  `approvals.ndjson` with `kind: "review"` and `before` = `after`, the baseline's sha256 as the page
  was shown it (`POST /__pxsig/mark-reviewed {id, sha256}`). The server answers 400 without a
  `sha256`, and refuses other bytes, an entry with no baseline, one with another decision, one being
  checked or that does not pass (or passed only on a retry), bytes its last check did not compare
  (each check row now records `baselineSha256`, the sha256 of the baseline file the engine compared:
  a baseline written since, outside pxsig, keeps the old row's pass, so it is re-checked first; a
  row from a check before 0.7.8 has none, so after the upgrade an entry is re-checked once before it
  can be marked), and bytes already reviewed. It writes no baseline. A check keeps the review, as it
  keeps a person's approval, while the baseline holds those bytes and the render passes at the first
  try; until a check drops it the inspector's Undo takes it back, and after that `pxsig approve undo
  <batch>` does (and removes its record from `reports/review.json`). Either logs an undo line that
  voids it and restores nothing. The MCP cannot mark reviewed, clear a review or reject over one
  (403, "rejecting a review needs a person: use the dashboard"). The ledger's `unreviewed` on an
  entry carries the `sha256` it assessed ([integrity.md](../docs/integrity.md#unreviewed-baselines),
  [server.md](../docs/server.md)).
