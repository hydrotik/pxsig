### Added

- **Mark reviewed: clear an unreviewed baseline that passes.** A baseline no person approved
  (written by `pxsig migrate`, `approve verify --adopt`, `check --update`, an assistant or a re-take
  before 0.7.8, changed outside pxsig, or with no log line at all) could be cleared only by approving
  a change, and an entry that passes has none: the inspector disables Approve on it. On such an
  entry the inspector now says it is unreviewed and what wrote it, and shows **Mark reviewed** in
  Approve's place. It needs the dashboard link, like Approve, and logs one line in
  `approvals.ndjson` with `kind: "review"` and `before` = `after`, the baseline's sha256 as the page
  was shown it (`POST /__pxsig/mark-reviewed {id, sha256}`). The server answers 400 without a
  `sha256`, and refuses other bytes, an entry with no baseline or that does not pass, and bytes
  already reviewed. It writes no baseline. The inspector's Undo takes it back until the entry's next
  check; after that, `pxsig approve undo <batch>` does. Either logs an undo line that voids it and
  restores nothing. The ledger's `unreviewed` on an entry carries the `sha256` it assessed
  ([integrity.md](../docs/integrity.md#unreviewed-baselines), [server.md](../docs/server.md)).
