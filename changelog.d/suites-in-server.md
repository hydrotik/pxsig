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
- **A decision on an entry that another of the project's manifests also has answers 409 unless
  the render on disk is the one its verdict is about.** Every manifest's check writes the same
  `latest/<id>.png`, so another manifest's check can replace the render the row describes. Each
  check row now records its render's sha256 (`renderSha256`), and the decision needs that row
  and an equal hash. Only an id in more than one manifest is affected: a mode suite that includes a
  mode the project's manifest already has (as `modes: "all"` does). Undos are not refused.
  To update: re-check the entry in the manifest you decide in (`pxsig check <id>` or Re-check in
  the dashboard for the project's manifest, `pxsig check --full --suite <name> --only <id>` for a
  suite), then decide it.

### Added

- **The server reads, re-checks and reviews suites.** `GET /__pxsig/suites` lists a project's
  suites, `GET /__pxsig/suite?suite=<name>` reads one suite's manifest and report, and
  `/__pxsig/data` carries each suite's report in `suites`. `POST /__pxsig/check {suite}` queues a
  check of the suite's entries. A decision (approve, reject, unreview, mark reviewed, the
  accessibility ones, approve story) acts on the suite a non-empty `suite` names, and without one
  on the project's manifest as before, with the same guards. A named suite that lacks the id is
  404, and so is an id only a suite has when no suite is named. A suite's entries are served under
  `/p/<project>/` as any other's ([server](../docs/server.md#suites)).
- **Check rows record their render's sha256** (`renderSha256`), in `check.json` and
  `check-<suite>.json` ([spec](../docs/spec.md#7-run-output)).
