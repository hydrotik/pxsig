### Behaviour changes

- **An accessibility decision in `reports/a11y-review.json` records the row it was made on.** An
  accept or a rejection through the server carries `suite` (the manifest it was made in: a suite's
  name, null for the project's) and, when its check row recorded one, `render` (the row's
  `renderSha256`) with `found` (the rule ids of the row's axe violations, when it had axe
  results). The server's `review` event carries them too, in `a11y`. A rejection is dated
  when it is made, not by an earlier note of the person's.
  To update: nothing to do; a reader of `a11y-review.json` that lists its fields sees up to three
  more.

### Fixed

- **An accessibility decision no longer outlives the check it was made on.** A check report
  brought into the store (CI's, copied in), or `pxsig check --suite <name>` without `--out check`
  (which writes `check-<name>.json`), left an old accept or rejection in `reports/a11y-review.json`: the
  dashboard and the MCP tools showed the entry's violations as decided. Only the server's check, or
  a `pxsig check` that writes `check.json`, dropped such a decision. Now it counts only while every
  check report's row of the entry is the row it was made on (without an error, the same render and violations; for
  an accept, with `a11y.json` still holding the list it wrote), was checked no later than the
  decision, did not check accessibility, has no check time and no render, or comes from a check
  since that keeps it (for an accept:
  `a11y.json` still holds the list it wrote, and axe found nothing off it). For one that recorded
  its render, its own manifest's row, if it checked accessibility, must also be that row or such a
  check. The dashboard,
  `pxsig_a11y`, `pxsig_entry`, `pxsig_rejected` and `rejection-dismiss` ignore any other, and the
  server drops it when it next records an accessibility decision on that entry
  ([server.md](../docs/server.md#writing)). Nothing to do: the entries show up for review again.
