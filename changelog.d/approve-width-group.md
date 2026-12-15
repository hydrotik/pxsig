### Behaviour changes

- **`pxsig approve undo` restores suite entries.** It reads the store's suite manifests
  (`manifest.<suite>.json`) as well as the project's, so a batch that approved a suite's entries
  (a width group, or `check --suite <name> --update`) is restored instead of refusing those
  entries as "not in the manifest any more". Suite entries it restores or moves to trash/ are not
  re-checked by the undo: the output names the `pxsig check --suite <name> --only <ids>` that
  re-checks them, and `--json` adds it as `suiteRecheck`.
  To update: nothing to do.

### Added

- **Approve or reject a width group.** `POST /__pxsig/approve-group {suite, group, viewed?,
  generatedAt?}` approves the waiting widths of one capture in a width suite as one batch, with one
  `approvals.ndjson` line per width carrying `group` and `viewed`; `pxsig approve undo <batch>` takes
  the whole group back. Each width passes every
  guard an approve of it alone passes, and a width whose masks changed, whose render is not the one
  its check row is about, or that an approve of it alone would refuse is left out with why. With
  `responsive.reviewEveryWidth: true` the server refuses the approval until every changed width is
  reported viewed for the check that was shown. `POST /__pxsig/reject-group {suite, group, note?}`
  rejects every changed width with one note. Both need a person: the dashboard link or the CLI's
  token, never the MCP's ([server](../docs/server.md#width-groups)).
