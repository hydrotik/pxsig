### Fixed

- **`pxsig serve` stalls far less after each decision and check.** The integrity ledger it computes
  again after every approve, reject, mark-reviewed, undo and check asked git whether store files are
  conflicted, whether git treats `.psig` files as binary, whether `reports/` is git-ignored and, run
  from a git checkout of pxsig, about the dashboard source, with the server's only thread waiting on
  each answer. It now asks them side by side without blocking, so other requests (the dashboard's
  next decision, its live events, Storybook's status) are answered meanwhile. Two checks still run
  git synchronously: the dashboard build check, only from a git checkout of pxsig serving a build of
  another commit, and, when the config sets a gate to warn, the readiness count. Each pass also read
  and hashed every baseline in full; it now reuses what it read while a baseline's size, mtime,
  ctime and inode are unchanged and it was not changed in the last 2 seconds.
- **The dashboard's data and a suite entry's images are quicker to answer.** `GET
  /__pxsig/data` parsed the last 100 lines of `history.ndjson` on every request, each holding
  every entry's result; it now keeps them and parses only the lines a check appends. Check
  reports and suite manifests are parsed again only once they change, instead of several times
  per request and per decision. Reading a log's last lines (`tailLines`) counts newlines natively.
- **The MCP tools `pxsig_entry`, `pxsig_stale` and `pxsig_history` read less of the history.**
  `pxsig_entry` and `pxsig_stale` read `history.ndjson` only for a row with no `checkedAt` of its
  own, and `pxsig_history` reads only the lines it returns.
