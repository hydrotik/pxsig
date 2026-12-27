# Integrity

A passing check says nothing about what it did not render: a story with no manifest entry, a
baseline with no image to show, a verdict older than the code it judged. The integrity layer joins
every source pxsig has, gives each entry and each component a status, and repairs what it can
repair with proof. It never writes a signature and never approves anything.

```bash
pxsig doctor                          # per-component status
pxsig doctor --repair                 # the safe repairs, as a dry-run plan
pxsig doctor --repair --apply         # run them
pxsig doctor --ci                     # in CI: fail on error-severity codes only
```

The server keeps the ledger current on its own (on start, after every check, and when sources,
baselines, renders or the manifest change), and writes it to disk only while it holds the store lock. A full check writes it at the end of its run.

## Sources

| Source               | Where                                                                                                                                                                                                                                                            | Used for                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Story index          | Storybook's `<storybook.url>/index.json` when it answers with a valid index; else (doctor) the build in `storybook.staticDir`; else a static scan of `*.stories.{tsx,ts,jsx,js}` under `srcRoot`, with ids built by Storybook's rules                            | `unregistered`, `orphaned`                                         |
| Manifest             | `<store>/manifest.json`; suite manifests own their baselines too                                                                                                                                                                                                 | every entry                                                        |
| Config               | `pxsig.config.json`: `nonVisual`, `integrity`                                                                                                                                                                                                                    | `excluded`, options                                                |
| Baselines            | each entry's `.psig`                                                                                                                                                                                                                                             | `unbaselined`, `missing-baseline-image`                            |
| Latest renders       | `<store>/renders/latest/<id>.png`                                                                                                                                                                                                                                | `missing-render`, `stale`                                          |
| Diffs                | `<store>/diffs/latest/`: diff images, and `<id>.baseline.png`, the signature reconstruction the engine writes for failures                                                                                                                                       | fallback display image                                             |
| Last report          | `<store>/reports/check.json` rows                                                                                                                                                                                                                                | `ok`, `changed`, `flaky`, `render-error`, `never-checked`, `drift` |
| Review and approvals | `<store>/reports/review.json`, `<store>/approvals.ndjson`                                                                                                                                                                                                        | an approved change is not `changed`                                |
| a11y baseline        | `<store>/a11y.json`                                                                                                                                                                                                                                              | `a11y-new`                                                         |
| Source freshness     | modification times under the source roots, traced to entries through the engine's import graph (`pxsig affected`); from the CLI without the binary, or above `maxTracedFiles` edited files, the story file's folder (the server passes every edit to the engine) | `stale`                                                            |

Reading writes nothing in the store except the ledger and the engine's pairs cache in
`<store>/cache/` (with a gate on warn by config, `pxsig doctor` also appends its readiness line).

## Status codes

Codes are stable. They are never renamed, only added to. An entry carries every issue that
applies, most severe first; its status is the first one. A component's status is the most severe
status among its entries.

| Code                     | Severity | Meaning                                                                                                                                                                                                            | Safe repair                                                           |
| ------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `unregistered`           | error    | The story is in the index and in scope, but not in the manifest. Nothing renders or checks it.                                                                                                                     | `register`                                                            |
| `render-error`           | error    | The last render failed: a timeout, a missing selector, Storybook's error page.                                                                                                                                     | `recheck`                                                             |
| `never-checked`          | error    | In the manifest with a signature, but absent from the last report. The reason says why.                                                                                                                            | `recheck`                                                             |
| `missing-baseline-image` | error    | The `.psig` baseline has a signature but no image. The dashboard cannot show the baseline.                                                                                                                         | `restore-baseline-image`                                              |
| `legacy-format`          | warn     | A pre-0.2 `.pxsig.json` baseline: it holds the signature but cannot hold an image. The issue's `hint` names the fix.                                                                                               | `convert-legacy`                                                      |
| `unbaselined`            | warn     | In the manifest without a baseline: new, waiting for a person to approve its first render.                                                                                                                         | none                                                                  |
| `missing-render`         | warn     | No latest render on disk.                                                                                                                                                                                          | `recheck`                                                             |
| `orphaned`               | warn     | A baseline with no manifest entry, or an entry whose story left the index (renamed or deleted).                                                                                                                    | none; `--prune` moves the files aside                                 |
| `changed`                | warn     | The gate failed and nobody approved the change.                                                                                                                                                                    | none                                                                  |
| `flaky`                  | warn     | Failed, then passed on a fresh render.                                                                                                                                                                             | none                                                                  |
| `stale`                  | warn     | A source the entry depends on changed after its verdict, or its render was rewritten after it.                                                                                                                     | `recheck` with `--stale` (or where a later step needs a fresh render) |
| `a11y-new`               | warn     | axe reports violations not in the a11y baseline.                                                                                                                                                                   | none                                                                  |
| `skipped-unaffected`     | info     | A partial run (`check --since` / `--changed`) left it out because no edit it traced can change it, and there was no earlier verdict to carry forward. It has a baseline: ok, but not verified by a run of its own. | none (a full check verifies it)                                       |
| `drift`                  | info     | Passes the gate while its render differs from the baseline image (the row's `differs`; SSIM below 1 on a row from an engine before 0.7.7). Its baseline stays as it was: see [Drift](#drift).                      | none                                                                  |
| `excluded`               | info     | Left out by `nonVisual`, `parameters.pxsig.disable` or the `no-pxsig` tag.                                                                                                                                         | none                                                                  |
| `ok`                     | info     | Covered, rendered, checked, fresh and passing.                                                                                                                                                                     | none                                                                  |

Override a severity per code in the project config:

```json
{ "integrity": { "severity": { "unbaselined": "error" } } }
```

A spec v1 `.pxsig.json` baseline cannot hold an image, so it reports `legacy-format` (a warning),
not `missing-baseline-image`. `pxsig doctor --repair --apply` converts it to a `.psig` when its
latest render passes the gate; `pxsig migrate` moves a whole pre-0.2 store (see
[migrating.md](migrating.md)); the engine's `pxsig pack` converts one file by hand.

Entries left out of a `check --since` run in CI (a fresh report, no earlier rows) report
`skipped-unaffected`, not `never-checked`, so a PR run is not failed by entries it was right to
skip.

### Setup problems

Problems with the setup sit outside the entries, in `setup`:

| Code                     | Severity                          | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storybook-index-broken` | error                             | Storybook answered, but not with a story index (for example "Unable to index files").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `storybook-unreachable`  | info                              | Storybook did not answer and no build was read; the static scan was used.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `project-empty`          | warn                              | The project has no stories: none in its story index under `srcRoot`, none in its manifest, no baseline. Most often a package registered as a project that is not one, such as a dashboard adapter (an adapter belongs to a project's `dashboard.ui`, not to `pxsig.workspace.json`'s `projects`: [ui/build-adapter.md](ui/build-adapter.md)), or a `srcRoot` that names the wrong folder. Not reported behind `storybook-index-broken`. `integrity.severity` can change it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `line-endings`           | warn                              | A store record (manifest, `approvals.ndjson`, `a11y.json`) is checked out with CRLF line endings, or git does not treat `.psig` files as binary. Both happen on Windows without the store's `.gitattributes` (`pxsig init` writes it for new stores). The reason names the fix.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `log-torn`               | warn                              | Lines of `approvals.ndjson` a crash cut short (a write that never got its newline). Every reading leaves them out; `pxsig doctor --repair --only log-torn --apply` (a person at a terminal) removes them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `verify-unlogged`        | warn                              | Baselines with no line in `approvals.ndjson`. `pxsig approve verify` fails on them (strict by default since 0.4.0). For baselines from before pxsig kept a log, a person runs `pxsig approve verify --adopt` once ([migrating.md](migrating.md)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `store-conflict`         | error                             | A merge or rebase left store files or baselines conflicted (`git ls-files -u`). `pxsig check` refuses to run until they are resolved (the server's checks and decisions do not test for it): see [ci.md](ci.md#rebasing-with-baselines).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `reports-not-ignored`    | warn                              | The store's `reports/` is not git-ignored, or git could not say (an error, or git did not start; the reason says which), so a reason given with a decision, a rejection's note or a rejection packet is not kept (it could reach a commit): add `reports/` to the store's `.gitignore` (`pxsig init` writes it), or fix git. `integrity.severity` can change it ([decisions.md](decisions.md#reasons-stay-on-the-machine)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `approvals-identity`     | warn (`git-email`), info (`none`) | `pxsig.config.json` or the workspace file's `defaults` (`pxsig.workspace.json`) still sets `approvals.identity`, which pxsig no longer reads (0.7.6): no log line names a person; the commit and the pull request say who (`pxsig approve log --trace`). Remove the key from each file the finding names. `integrity.severity` can change it ([decisions.md](decisions.md#no-log-names-a-person)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `log-legacy-personal`    | info                              | Lines of `approvals.ndjson` and `a11y-decisions.ndjson` written before 0.7.6 that carry a reason or a `by` (`count`: both together; a reason pxsig wrote itself, such as an undo's, is not counted). New lines carry neither; old lines stay, as the log is append-only and git history keeps them either way. `integrity.severity` can change it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `env-mismatch`           | warn                              | Entries rendered in a different environment than their baseline (a major field differs: the browser's major version, the fonts, the GPU class, timezone, locale, or the faces a render's text was drawn in, `fonts.used`; [configuration.md](configuration.md#env)). The reason names the count and the fields (`fonts.used: +Arial, −a system fallback font`); when only the CPU architecture differs on the same OS (`os.arch x64→arm64`, the container image run natively on Apple silicon), it also names `pxsig browser start --platform linux/amd64` ([container.md](container.md#architecture)). One setup finding, never a per-entry code, so story cards are unchanged, and so is `doctor`'s exit unless `integrity.severity` raises it to `error` (exit 2). Baselines that record no environment never count.                                                                                                                                                               |
| `gate-color-off`         | warn                              | Entries the last check judged with the color rule off (`gate.color: false`), with one of its checks off (`minArea` or `minCells` 0), or with a key past its limit (`deltaE` 10, `minArea` 1024, `cellDeltaE` 15, `minCells` 16), from any layer: the project, the workspace `defaults`, a story's gate. Read from each row's resolved gate in `check.json`. A color change in a small area passes those entries ([configuration.md](configuration.md#gatecolor)). A warning at least: `integrity.severity` can raise it to `error`; a lower value (`info`) is not applied, and the reason names it.                                                                                                                                                                                                                                                                                                                                                                                   |
| `drift-high`             | warn                              | The last check's [drift](#drift) is at or over `drift.warnAt`: at least `count` passing entries (default 5) differ from their baseline, and they are at least `share` (default 20%) of the passing entries. A change the gate does not see passes this way, and the baselines stay as they were. Read from `check.json`'s `summary.drift`. A warning at least, like `gate-color-off`: `integrity.severity` can raise it to `error`; a lower value is not applied, and the reason names it. Never a verdict.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `engine-old`             | warn                              | The engine binary's major.minor version is older than the CLI's (a stale `PXSIG_BIN`, a platform package left behind): baselines it writes carry no render environment.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `enforcement-warn`       | info                              | The config sets gates to warn mode ([configuration.md](configuration.md#enforcement)): the reason names them, where they are set, `warnUntil`, and the would-fail runs so far. The quiet a11y default adds nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `enforcement-ending`     | warn                              | A gate on warn is enforced from `warnUntil`, within `noticeDays`: the reason says when. Extend the date in a pull request to keep warn mode.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `enforcement-expired`    | info                              | `warnUntil` passed: the gates that were on warn have been enforced since. Shown for `noticeDays` after the date.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `image-mismatch`         | warn                              | Inside the container image (`PXSIG_IMAGE` set): the image is built for a different Playwright than the one that resolves, or runs a different pxsig than the project pins. Use the image tag for the project's versions ([container.md](container.md)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `path-portability`       | warn                              | A baseline path Windows cannot check out (a reserved name such as `CON` or `NUL`, a trailing dot or space, one of `<>:"\|?*`, over 240 characters), or two baseline paths that differ only in case.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `unreviewed-new`         | warn                              | Baselines no person approved, written from 0.7.7 on (by `check --update`, an adoption, a migration, an assistant, or bytes no log line wrote): growth past the review queue ([Unreviewed baselines](#unreviewed-baselines)). The reason names the first three and what wrote them. `integrity.severity` can raise it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `name-invalid`           | error                             | A state name, or the name of a mode in an entry id (any mode an entry renders in other than the default mode, and the default mode too in a width suite), that is not lower-case letters, digits and hyphens, or a state's `action` that is not `hover`, `focus`, `click`, `rightclick` or `press` ([configuration.md](configuration.md#story-parameters)), in the manifest (one written before 0.8.0, or edited by hand: `pxsig manifest` refuses such names and writes nothing). The reason names the first three, with the story that uses each. An error at least: `integrity.severity` cannot lower it, and a lower value is named in the reason. A name with `/`, `\` or a control character makes an entry id that is not a file name ([spec.md](spec.md#entry-id)): `pxsig doctor` refuses a manifest that holds one, naming the entry.                                                                                                                                       |
| `review-order`           | warn                              | `approvals.reviewOrder` names a file that is missing or not JSON: the review queue is ordered by component name.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `baseline-pair-mismatch` | error                             | Baselines whose record and image come from different renders: the image, captured as `capture` would at the record's grid, does not have the record's `sha256` (the engine's `pxsig pairs`). The gate reads the record and the inspector shows the image, so such an entry can fail with nothing to see. `ids` names every entry and `pairs` the first 12 hex characters of each one's record and image sha256; `pxsig doctor` lists them. The fix: `pxsig approve repair-records` lists the entries whose record can be written again from their own image, and `--yes` (a person at a terminal) or the dashboard's record repair (Repair `<n>` records on Review Stories' Records to repair) writes them ([cli.md](cli.md#record-repairs)); review each of the others in the dashboard. An error at least: `integrity.severity` cannot lower it, and a lower value is named in the reason. An engine that cannot check the pairs (older than the CLI) is a warning under this code. |
| `dashboard-stale`        | warn                              | A dashboard build `pxsig serve` passes over: the one `PXSIG_DASHBOARD_DIR` names, else the project's `dashboard.ui` build, is from another pxsig version or records none, so serve serves the prebuilt dashboard. Run from a git checkout of pxsig, also a build when the paths that feed the build differ between its recorded commit and the checkout's HEAD, or its uncommitted changes (by fingerprint) are not the checkout's, and the prebuilt dashboard itself when serve would serve it and it is out of date that way (rebuilt with `pnpm build:dashboard`); a build with no commit, as from an installed pxsig, is compared by version only. The reason names the build and the command that rebuilds it (`pxsig dashboard build`, with `--out` for a `PXSIG_DASHBOARD_DIR` folder).                                                                                                                                                                                        |

The workspace-level codes (`project-unlisted`, `project-missing`, `version-skew`) are in
[monorepo.md](monorepo.md). A `warn` setup problem never changes `doctor`'s exit code.

## Drift

A passing entry keeps its baseline. When its render differs from that baseline (a color change
in a small area that the gate does not see, a sub-pixel shift, noise), nothing records the
difference: the next run compares with the same old baseline, and `approve plan` takes only
changed and new entries. Every check counts these entries, so a run where many of them drift
together is visible, not passed in silence. Nothing here changes a verdict or an exit code.

An entry **drifts** when it passes (not skipped, flaky or a render error) and its row's `differs`
is `true`: the engine compared the render with the baseline image in the `.psig`, and at least one
pixel differs (a render of another size counts as different). `differs` is `null` on a failing
row and when the baseline holds no image; a row from an engine before 0.7.7 has no `differs`, and
drifts when its SSIM is below 1 ([spec.md](spec.md#verdicts)).

Each check writes `summary.drift` to `check.json`:

| Field      | Meaning                                                                                                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `count`    | Checked entries that drift, rendered in their baseline's environment (or an unknown one).                                                                                     |
| `of`       | Checked entries that pass, in the same environments: the share's denominator.                                                                                                 |
| `share`    | `count / of`, to 3 decimals.                                                                                                                                                  |
| `otherEnv` | Entries that drift and were rendered in a different environment than their baseline (`envMatch: mismatch`). Not in `count`: the `env-mismatch` warning already explains them. |
| `warnAt`   | The thresholds in force (`drift.warnAt`, [configuration.md](configuration.md#drift)).                                                                                         |
| `warn`     | `count` and `share` both reach `warnAt`: the `drift-high` setup warning.                                                                                                      |

The count shows wherever the run is read:

- the check prints `[check] drift: 12 of 162 passing entries (7.4%) differ from their baseline,
  within the gate → pxsig list drift` (only when one drifts, counting those rendered in another
  environment), and at or over `warnAt` says so;
- `summary.md` adds a `Drift:` line, `⚠️ Drift:` at or over `warnAt`;
- `--sarif` adds one `pxsig/drift` note for the run, never one per entry;
- `pxsig doctor` has a `Drift` row (`--json` and `pxsig_doctor`: `drift`, the summary above), and
  `drift-high` among the setup problems when `warn`;
- the dashboard's Overview lists "Passing, but differs from the baseline" in Open Items while
  any entry drifts, opening Stories with that filter; `pxsig list drift` lists the same entries.

**The defaults.** On pxsig's own dashboard screens, re-rendering the same content in CI made 7 to
12 of 162 passing entries differ from their baselines (at most 7.4%), while a recolor of every badge,
under the gate before the color rule, made 136 of 161 (84.5%) pass while differing. `share` 20%
sits well above that noise and far below the miss; `count` 5 keeps a small project from warning
on two or three entries. A project with more noise raises them, up to `count` 100 and `share` 50%.

## The ledger

`<store>/reports/integrity.json`, rewritten atomically:

| Field           | Content                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `schemaVersion` | `1`                                                                                                                                                                      |
| `generatedAt`   | When it was computed                                                                                                                                                     |
| `sources`       | What was read: story index (live or static, counts), manifest, config, report, renders, signatures, approvals, review, a11y baseline, staleness method                   |
| `setup`         | Setup problems (above)                                                                                                                                                   |
| `summary`       | `status` (`clean`, `warnings` or `attention`), `headline`, counts by severity, status and code                                                                           |
| `components`    | One row per component: status, severity, counts per code                                                                                                                 |
| `entries`       | One row per entry: `id`, `story`, `component`, `status`, `severity`, `issues[]` with `code`, `severity`, `reason`, and `unreviewed` when no person approved its baseline |

## Unreviewed baselines

A baseline is reviewed when a line of `approvals.ndjson` for its entry, made by a person, logged
exactly the bytes it holds now (the line's `after` is the `.psig` file's sha256). A person's line
came through the dashboard or the CLI (`via`), carries no assistant marker (`agent`) and is not an
undo or a record repair (`kind: "record-repair"` approves no change). Every other baseline is unreviewed:

- written by `pxsig migrate`, `pxsig approve verify --adopt`, `pxsig check --update`, or an
  assistant (MCP, or a process with a marker);
- with no line in the log at all (from before pxsig kept one, or copied in);
- holding bytes no line logged (changed outside pxsig; `approve verify` calls it a mismatch).

An undo back to bytes a person approved is reviewed again; a migration that rewrote an approved
baseline's format is not (the new bytes were never looked at). A re-take for a new render
environment keeps the review of the baseline it replaced, when that one was reviewed and its line
says it passed the gate against it (`kind: "environment"`, `passed: true`, not an assistant's):
`pxsig check --update --kind environment` writes such lines from 0.7.8 on, and the pxsig
repository's `screens:check --update --kind environment`. A re-take over an unreviewed baseline
stays unreviewed. A line with the kind alone keeps nothing: before 0.7.8, `check --update` wrote
renders under any kind without comparing them.

**Clearing one.** A changed or new entry is reviewed by approving it. One that passes has nothing to
approve: open it in the inspector (from the Coverage view's "Unreviewed" tile, or anywhere), look at
its baseline, and choose **Mark reviewed**, in Approve's place (0.7.8). It needs the dashboard link
or the CLI's token, like Approve; the MCP's token is refused. It logs one line, `kind: "review"`,
with `before` and `after` both the baseline's sha256 as the page was shown it, and writes no
baseline. The server refuses other bytes; bytes the entry's last check did not compare (the check
row's `baselineSha256`: a baseline written since, outside pxsig, keeps the old row's pass and
images, so re-check it first); an entry being checked, with another decision, or that passed only on
a retry; and bytes already reviewed (by a person's line, or by a re-take that passed against
reviewed bytes). A check keeps the review, as it keeps an approval, while the baseline holds those
bytes and the render passes at the first try. Until a check drops it, or a check report no longer
bears it out ([server.md](server.md#writing)), the inspector's Undo takes it back; after that,
`pxsig approve undo <batch>` does, from a terminal, and removes the review's record from
`reports/review.json`. Either logs an undo line that voids the review and restores nothing. The
server's unreview of a review the reports no longer bear out only clears its record and logs
nothing; `pxsig approve undo <batch>` still voids it in the log. What wrote the bytes is read past
a review and its undo, so an undone review puts the baseline back where it was in the queue.

**The queue only shrinks.** An unreviewed baseline whose bytes were written before 0.7.7 (its line
names an older pxsig) or that has no line at all is in the review queue; no newer pxsig adds to it.
One written without review from 0.7.7 on, or holding bytes no line logged while its entry has
lines, is new: the setup warning `unreviewed-new` names it. Nothing fails on either unless `integrity.severity` raises `unreviewed-new` to `error`: an entry keeps
its status and issues, and carries `unreviewed` beside them.

**The order.** The components an adapter uses first, then the most used, then the rest. pxsig
cannot know either, so `approvals.reviewOrder` in `pxsig.config.json` may name a
workspace-relative JSON file:

```json
{ "first": ["Badge", "Button"], "usage": { "Badge": 14, "Card": 9 } }
```

Components in `first`, in that order, then by `usage` (most first), then by name; within a
component, by entry id. A component matches by its ledger name or that name's last segment
(`components/Badge` matches `Badge`). Without the file, by name.

**Where it shows.** The ledger: `unreviewed` on each such entry (`queue`: its place from 1, or
`new: true`; `by`: what wrote it; `sha256`: the bytes assessed, which Mark reviewed sends back), `unreviewed` on its component (the count), and
`summary.unreviewed` (`count`, `queue`, `new`, `order`, `next`: the first ten ids). `pxsig doctor`
and `pxsig status` print a line when there are any; the MCP `pxsig_status` returns `unreviewed`.
The dashboard's Coverage view shows an "Unreviewed" tile; choosing it lists the components and
their entries in queue order, and each entry's detail says what wrote it and its place.

## Repairs

`pxsig doctor --repair` prints a plan. `--apply` runs it. `--only` limits it to some actions.

`restore-baseline-image` and `convert-legacy` write baseline files, so they need a person: the
dashboard's **Run safe repairs** (with the dashboard link), or `pxsig doctor --repair --apply` run
by a person at a terminal (stdin and stdout a terminal, `CI` not set, no assistant's marker).
Anywhere else (an assistant, CI, a script without the CLI's token, the MCP's `pxsig_doctor`) they
are planned blocked, with the reason, and the other steps run. Naming one in `--only` with
`--apply` exits 3 in the CLI; the MCP's `pxsig_doctor` refuses it with an error. Through a running
server, the CLI at a terminal sends the CLI's token. For a caller with neither the dashboard link
nor the CLI's token the server plans them blocked, and refuses (403) a request with `apply: true`
whose `only` names one.

| Action                   | For                                                                                                                                                                                      | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `register`               | `unregistered`                                                                                                                                                                           | Adds the stories to the manifest, with modes and states from `parameters.pxsig`, and **no signature**. They show as new and wait for a person to approve their first render. The entries it adds are rendered by the `recheck` step of the same run, so a new story takes one run. A story whose parameters cannot be read, or are refused ([configuration.md](configuration.md#story-parameters)), is reported and left out; the rest go on. An existing signature at a new entry's path (a story renamed back) is adopted as it is, and logged. Needs a running, healthy Storybook. The previous manifest is kept in `<store>/reports/manifest-history/`. |
| `recheck`                | `never-checked`, `missing-render`, `render-error`, the entries `register` added; `stale` only with `--stale`, or where `restore-baseline-image` or `convert-legacy` needs a fresh render | Re-renders and re-checks the entries, through the server when it is running. Never writes a baseline, and never re-renders an orphaned entry. The result counts what the check recorded (`N of M entries re-checked`); a check that could not run reports `not re-checked: <why>`.                                                                                                                                                                                                                                                                                                                                                                          |
| `restore-baseline-image` | `missing-baseline-image`                                                                                                                                                                 | Takes the entry's latest render, checks it against the signature with a fresh engine check (no cache), and only if it passes the gate, adds it to the `.psig` with `pxsig attach`. Otherwise the entry stays flagged.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `convert-legacy`         | `legacy-format`                                                                                                                                                                          | Gates the latest render against the `.pxsig.json` the same way; only if it passes, packs the record (unchanged, read back and compared by `pxsig pack`) with the render as its image into a `.psig` beside it, points the manifest entry at it (the previous manifest is kept in `manifest-history/`) and moves the `.pxsig.json` to `<store>/trash/`.                                                                                                                                                                                                                                                                                                      |
| `prune`                  | `orphaned`                                                                                                                                                                               | Only with `--prune --apply`, by a person at a terminal, after typing a confirmation phrase. Moves the orphaned files to `<store>/trash/<timestamp>/` and drops manifest entries whose story is gone. Nothing is deleted.                                                                                                                                                                                                                                                                                                                                                                                                                                    |

Codes with no safe repair (`changed`, `flaky`, `unbaselined`, `a11y-new`, `stale` without
`--stale`, and `orphaned` without `--prune`) are listed under "Needs a person", with what to do.

Stale verdicts are warnings, and re-checking them can take a long time in a large store (every
entry a widely shared file feeds), so a repair of the errors leaves them alone. `pxsig check
--since <ref>` or `pxsig doctor --repair --stale --apply` re-checks them.

### New stories

A story just written is `unregistered` until it is registered. Any of these registers it and
renders it in one step:

- **Run safe repairs** in the dashboard, or `pxsig doctor --repair --apply`;
- `pxsig check <story-id>` or `pxsig check --full --only <story-id>`, the MCP's
  `pxsig_check { stories }`, the Storybook panel's **Check story**, or `POST /__pxsig/check`: a
  name the manifest does not have is registered first when Storybook is healthy. A name that
  cannot be registered (Storybook down, not in the index, outside `srcRoot`, excluded, a mode or
  state the story does not have) is skipped with the reason.

Either way the entries arrive without a signature (`unbaselined`, "Needs a first approval" in the
dashboard's banner) until a person approves their first render, one entry at a time (with
`approvals.byStory` on, the inspector's **Approve story** approves every mode and state of a story in
one click). A story renamed back is the exception: the signature already at its path is adopted
as it is, and logged.

### Guarantees

These hold for every repair, and are covered by tests:

- **Signatures never change.** No file the repair code writes is a `.psig`, a `.pxsig.json` or in the baselines folder: its
  writes to the manifest, the logs and the reports go through a guard that refuses them. Baseline files it only moves, whole,
  into `trash/` (prune, and the `.pxsig.json` that `convert-legacy` replaced). `pxsig attach` (the engine) adds an
  image only to a `.psig` that has none, and `pxsig pack` converts a `.pxsig.json`; both verify
  afterwards that the record and signature bytes are byte for byte the same.
- **A missing image is restored only from a render that passes the gate** against the existing
  signature.
- **Nothing is approved.** New stories arrive without a signature, except a story renamed back,
  whose existing signature is adopted as it is and logged.
- **Nothing is deleted.** Pruning moves files into the store's `trash/`.
- **Every action is logged** in `<store>/reports/repairs.ndjson`: how it was asked for (`via`;
  `agent` under an assistant's marker), when, what, why, the result.
- Each step checks its precondition right before it acts.

## `pxsig doctor`

```
pxsig doctor [--project x] [--component name] [--status code,code] [--limit 40]
             [--offline] [--ci] [--fail-on error|warn|info]
             [--repair [--only register,recheck,restore-baseline-image,convert-legacy,log-torn] [--apply] [--prune] [--stale]]
```

| Flag          | Meaning                                                                                                                                                                                                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--component` | Only components whose folder contains this text.                                                                                                                                                                                                                                                             |
| `--status`    | Only entries with these codes (comma-separated).                                                                                                                                                                                                                                                             |
| `--limit`     | Rows shown per table (default 40).                                                                                                                                                                                                                                                                           |
| `--offline`   | Do not fetch the Storybook index; use the static scan.                                                                                                                                                                                                                                                       |
| `--ci`        | Same as `--fail-on error`.                                                                                                                                                                                                                                                                                   |
| `--fail-on`   | Lowest severity that makes the exit code 1. Default `warn`. `info` also fails on info findings (`skipped-unaffected`), never on `ok`, `excluded` or `drift`.                                                                                                                                                 |
| `--repair`    | Plan the safe repairs.                                                                                                                                                                                                                                                                                       |
| `--apply`     | With `--repair`: run them.                                                                                                                                                                                                                                                                                   |
| `--only`      | With `--repair`: these actions only. `log-torn` is planned only when named: with `--apply`, a person at a terminal types `REMOVE <n> TORN LINES` and the approval-log lines a crash cut short are removed (every complete line keeps its bytes). It cannot run beside the server, which appends to that log. |
| `--prune`     | With `--repair --apply`: also move orphans to `trash/`. A person at a terminal only.                                                                                                                                                                                                                         |
| `--stale`     | With `--repair`: also re-check entries whose verdict is stale.                                                                                                                                                                                                                                               |

| Exit | Meaning                                                                                                                                                                                                                              |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | No entry at or above the `--fail-on` severity (for `info`: no info finding)                                                                                                                                                          |
| 1    | At least one entry at or above it (while the doctor gate is on warn: `enforcement.advisoryExit`, 0 by default; [configuration.md](configuration.md#enforcement))                                                                     |
| 2    | Setup error: no manifest, unknown project, bad flag, or a setup problem at `error` severity (`storybook-index-broken`, `store-conflict`, `baseline-pair-mismatch`, `name-invalid`, or a code `integrity.severity` raises to `error`) |
| 3    | `--prune`, or `log-torn`, `restore-baseline-image` or `convert-legacy` named in `--only` with `--apply`, where no person is at a terminal, or the store lock's holder went quiet and only a person may take it over                  |

The report also lists the masks in force ([configuration.md](configuration.md#masks)): every
`[data-volatile]` element is masked wherever it renders (a component sets it, so it is not listed
per project), then each `capture.ignore` / `capture.addIgnore` selector with its layer
(`workspace defaults` or `project config`), and how many baselines record masks. `--json` and
`pxsig_doctor` carry it as `masks`. Information only: it never changes the exit.

It also shows the last check's [drift](#drift) (`Drift`; `--json` and `pxsig_doctor`: `drift`,
check.json's `summary.drift`, or counted from its rows for a report from before 0.7.7).
Information only, beside the `drift-high` setup warning: it never changes the exit.

The MCP tool `pxsig_doctor` and the server's `POST /__pxsig/repair` run the same repairs, but for
the ones that write baseline files ([above](#repairs)): `pxsig_doctor` plans `restore-baseline-image`
and `convert-legacy` blocked, and the server runs them only for the dashboard link or the CLI's
token. Neither can prune. `pxsig_doctor` with `repair: 'apply'` takes the store lock like the CLI (through the
server when the server holds the store) and refuses, changing nothing, while another process holds
it. `--repair --apply` needs one project and the store lock: when the server holds the
store, the CLI asks the server to run the repairs (`POST /__pxsig/repair`) and reports the result;
`--prune` then refuses, since it cannot run beside the server. Over several projects (`--all`, or
no project chosen in a multi-project workspace) the report covers each one; `--apply` refuses.

The summary's `infoFindings` counts info-severity entries other than `ok`, `excluded` and `drift`.
