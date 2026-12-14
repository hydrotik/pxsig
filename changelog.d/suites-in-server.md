### Behaviour changes

- **`pxsig check --suite <name>` beside a running `pxsig serve` now runs through the server's
  queue instead of refusing.** The server checks the suite's manifest into its
  `check-<suite>.json`, and the check reports those rows and exits with their code, as a check of
  the project's own entries beside the server does ([cli](../docs/cli.md)).
  To update: nothing to do; to keep the old refusal, pass `--no-server`.
- **A check of the project's manifest keeps the review decisions and open rejections of a suite's
  entries.** `pxsig check` without `--suite` used to drop them as entries gone from the manifest.
  To update: nothing to do.
- **Reject, A11y accept and A11y reject now answer 409 while the entry is being checked or waits in
  a check queue**, as Approve and Mark reviewed already did: the row they would be recorded on is
  about to be replaced. The undos are not refused.
  To update: nothing to do; decide once the check finishes.

### Added

- **The server reads, re-checks and reviews suites.** `GET /__pxsig/suites` lists a project's
  suites, `GET /__pxsig/suite?suite=<name>` reads one suite's manifest and report, and
  `/__pxsig/data` carries each suite's report in `suites`. `POST /__pxsig/check {suite}` queues a
  check of the suite's entries. A decision (approve, reject, unreview, mark
  reviewed, the accessibility ones, approve story) acts on the suite a non-empty `suite` names, and
  without one on the project's manifest as before, with the same guards. An id only a suite has is 404 without that suite named, as is a named suite that lacks the id; and an id in more than one manifest (a mode suite can repeat the
  project's ids) is decided only on the newest of their rows, else 409. A suite's entries are served under
  `/p/<project>/` as any other's
  ([server](../docs/server.md#suites)).
