### Behaviour changes

- **A visual decision in `reports/review.json` records the render it was made on.** An approval,
  rejection or Mark reviewed through the server carries `render`, the sha256 of the render its
  check row was about (the row's `renderSha256`), when the row recorded one; the status answer's
  `review` and the server's `review` event carry it too. A check report of another render then
  reads the entry as undecided.
  To update: nothing to do; a reader of `review.json` that lists its fields sees one more.

### Fixed

- **A review decision no longer outlives the render it was made on.** After merging main into a
  branch (main's baselines taken, as [ci.md](../docs/ci.md#rebasing-with-baselines) says), or
  whenever the baseline or the render changed since a decision, a check report brought into the
  store (CI's, copied in) left the old approval, rejection or review in `reports/review.json`: the
  dashboard and the Storybook sidebar showed the entries as approved with nothing to review, and
  `pxsig approve plan` blocked them with "state is approved, not changed or new". Only a check run
  by `pxsig check` or `pxsig serve` dropped such a decision. Now a decision counts only while the
  entry's check row (for a width suite's entry, its row in that suite's report) is the one it was
  made on, or while a check since compared the bytes an approval or review wrote and passed at the
  first try; every reader of `review.json` (the server's
  status and dashboard data, `pxsig list`, `pxsig approve plan`, the MCP tools, the integrity
  ledger, approving or rejecting a story or a width group) ignores any other, and the server drops
  it when it next records a decision on that entry ([server.md](../docs/server.md#writing)).
  Nothing to do: the entries show up for review again.
