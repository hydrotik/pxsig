### Behaviour changes

- **A visual decision in `reports/review.json` records the row it was made on.** An approval,
  rejection or Mark reviewed through the server carries `suite` (the manifest it was made in: a
  suite's name, null for the project's) and, when its check row recorded them, `render` and
  `baseline` (the row's `renderSha256` and `baselineSha256`). The status answer's `review` and the
  server's `review` event carry them too. Its own manifest's report of another render (or the same
  render against another baseline), or any report's row checked since that is not the row it was
  made on, then reads the entry as undecided, unless that check compared the bytes an approval or
  review wrote and passed at the first try.
  To update: nothing to do; a reader of `review.json` that lists its fields sees up to three more.

### Fixed

- **A review decision no longer outlives the render it was made on.** After merging main into a
  branch (main's baselines taken, as [ci.md](../docs/ci.md#rebasing-with-baselines) says), or
  whenever the baseline or the render changed since a decision, a check report brought into the
  store (CI's, copied in) left the old approval, rejection or review in `reports/review.json`: the
  dashboard and the Storybook sidebar showed the entries as approved with nothing to review, and
  `pxsig approve plan` blocked them with "state is approved, not changed or new". Only the
  server's check, or a `pxsig check` that writes `check.json`, dropped such a decision, so
  `pxsig check --suite <name>` writing `check-<name>.json` left them too. Now a decision counts
  only while every check report's row of the entry is the row it was made on, was checked no later
  than the decision, or comes from a check since that compared the bytes an approval or review
  wrote and passed at the first try; a decision that recorded its row also needs its own
  manifest's row to be that row or such a check. Every view of `review.json`, and every decision
  the server makes, ignores any other:
  the Storybook sidebar and the status answer, the dashboard, `pxsig list`, `pxsig approve plan`,
  the MCP tools and the integrity ledger read the entry as its new verdict; approving a story,
  approving or rejecting a width group, and Undo take it as undecided; and the server drops it when
  it next records a decision on that entry ([server.md](../docs/server.md#writing)). Nothing to do:
  the entries show up for review again.
