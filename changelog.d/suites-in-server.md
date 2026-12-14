### Behaviour changes

- **`pxsig check --suite <name>` beside a running `pxsig serve` now runs through the server's
  queue instead of refusing.** The server checks the suite's manifest into its
  `check-<suite>.json`, and the check reports those rows and exits with their code, as a check of
  the project's own entries beside the server does ([cli](../docs/cli.md)).
  To update: nothing to do; to keep the old refusal, pass `--no-server`.
- **A check of the project's manifest keeps the review decisions and open rejections of a suite's
  entries.** `pxsig check` without `--suite` used to drop them as entries gone from the manifest.
  To update: nothing to do.

### Added

- **The server reads, re-checks and reviews suites.** `GET /__pxsig/suites` lists a project's
  suites, `GET /__pxsig/suite?suite=<name>` reads one suite's manifest and report, and
  `/__pxsig/data` carries each suite's report in `suites`. `POST /__pxsig/check {suite}` queues a
  check of the suite's entries. A decision on a suite entry (approve, reject, unreview, mark
  reviewed, the accessibility ones, approve story) is judged in the manifest its `suite` names, or
  the one manifest that has its id, with the same guards; an id in more than one manifest (a mode
  suite can repeat the project's ids) needs `suite`, else 409. A suite's entries are served under
  `/p/<project>/` as any other's
  ([server](../docs/server.md#suites)).
