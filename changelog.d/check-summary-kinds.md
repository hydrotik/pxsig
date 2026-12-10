### Behaviour changes

- **The check's summary line counts new entries and render errors on their own.**
  `pxsig check --full` and a check handed to the server counted every entry that did not pass as
  `changed` and listed each as `CHANGED` (the server's re-check line counted them the same way), so
  a first run or a broken render read as a visual change. The line now reads `<n> changed`, then
  `<n> new` and `<n> errors` when there are any (`2 changed · 1 new · 1 error`), and each listed
  entry is `CHANGED`, `NEW` or `ERROR` (an entry with no verdict to approve: the render failed, the
  engine could not compare it, or its render was identical to many other failing entries', which
  points at an error overlay or a blank preview, not a design change), counted once as the first of
  error, new, changed that applies. A check handed to the server no longer counts or lists an entry
  approved since its verdict (one left from a cancelled check, or approved while it ran); the local
  check and the re-check line only see rows they just checked. This change leaves the exit code, the
  reports and `summary` in `check.json` as they were ([cli.md](../docs/cli.md#pxsig-check---full)).
  To update: a script that reads the count before `changed` from the `[check]` line and expects it
  to include new entries and render errors adds the `new` and `errors` counts, or, for a check of
  every entry, reads `summary.failed` from `check.json`; one that matches `  CHANGED <id>` also
  matches `  NEW     <id>` and `  ERROR   <id>` (the kind is padded to 7 characters).
