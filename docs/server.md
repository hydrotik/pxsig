# Server and dashboard

```bash
pxsig serve [--port 6070] [--watch] [--no-open] [--tab stories] [--project a,b] [--workspace dir] [--debug]
```

One server per workspace. It serves the dashboard and an HTTP API for every project, keeps one
engine process for renders and decisions (and a second one for tracing edits) and one pool of
warm browsers, and keeps each project's integrity ledger current.
Approving a baseline or re-checking a story then costs one render.

| Flag                       | Meaning                                                                                                                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--port <n>`               | First port to try (default: `server.port` in the workspace file, else 6070). If it is taken, the next ten are tried.                                                                                                                                    |
| `--watch`                  | When a file under a project's `srcRoot` changes, re-check only the entries it traces to. A file it cannot trace (an unimported `.json`) is printed, not a reason to re-check everything ([ci.md](ci.md#how-selection-decides)).                         |
| `--no-open`                | Do not open a browser tab. On Windows none is opened anyway: the link is printed.                                                                                                                                                                       |
| `--link [--open] [--copy]` | Print a new dashboard link from the running server and exit (a person at a terminal only, see [Guards](#guards)); with `--open`, also open it in the default browser (macOS and Linux); with `--copy`, also copy it to the clipboard (macOS and Linux). |
| `--tab <name>`             | Open the dashboard on this section.                                                                                                                                                                                                                     |
| `--project <a,b>`          | Serve only these projects.                                                                                                                                                                                                                              |
| `--workspace <dir>`        | The workspace root, instead of walking up from the current folder.                                                                                                                                                                                      |
| `--debug`                  | Print every program the server starts, with its arguments, on stderr (see [platforms.md](platforms.md#programs-pxsig-starts)).                                                                                                                          |

The server binds to `127.0.0.1` only: it is each developer's own, never deployed
([team.md](team.md)). On start it writes
`<workspace>/node_modules/.cache/pxsig/server.json` (`url`, `pid`, `startedAt`, `projects`), so the
CLI, the MCP server and the Storybook addon find it on whatever port it got. It removes the file
on exit. A second server started beside a running one (another port) leaves the file naming the
running server.

Each project needs a manifest. A project whose manifest is missing or unreadable is still listed,
with the error, and has no entries.

The flags of [configuration.md](configuration.md#layers) (`--storybook-url`, `--storybook-static`,
`--grid`, …) apply to every project the server opens.

The server reads each project's `pxsig.config.json`, the workspace file's `defaults`, the `PXSIG_*`
variables and its flags ([layers](configuration.md#layers)) once, when it starts: a change to them,
the gate included, applies after a restart. It re-reads the manifest before every check, with each
story's `parameters.pxsig` as `pxsig manifest` last recorded it. A `pxsig check` run without a
server, and a server check of every entry, record the project's gate in `check.json`
(`manifest.gate`), which Help › Gate shows; a story's gate, the `PXSIG_*` gate variables and the
binary's gate flags can override it for a run or a story. A server check of some entries leaves it
as it was.

**One writer per store.** The server takes each served project's store lock
(`<store>/reports/.lock`, with its pid, start time and URL) and holds it until it stops; every
write for that project (approve, reject, re-check, repair) runs in the server's queue. A CLI
`check --full` against a served project hands its selection to that queue; `doctor --repair --apply`
asks for `POST /__pxsig/repair`. When another process (a full check, a migration) holds a
project's lock at start, the server logs who, keeps trying every 2 s, and answers that project's
writes with 409 until it has the lock. Until then it writes nothing into that store: its
integrity ledger stays in memory (served by `GET /__pxsig/integrity`) and its run manifest goes to
a temp folder. `GET /__pxsig/projects` shows each project's `locked` state.

**Built Storybook.** When a project's `storybook.url` does not answer and its
`storybook.staticDir` holds a Storybook build, the server serves that folder on a free 127.0.0.1
port and renders against it (its origin is allowed like a Storybook's).

## Dashboard

`http://127.0.0.1:6070/report/` (the root redirects there).

| Section        | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview       | The latest check's counts and duration across the top. Below, on the left: open items (changed, new, rejected, render errors, components with coverage errors, new a11y violations, flaky), each linking to its list or starting a review, then stale entries by component as a heatmap (the 12 highest shares; a tile opens Coverage on that component). On the right: an errors card while there are render or coverage errors (each row opens where it is fixed, with the safe repair), then changed entries per run. One column on a narrow page. "Changed" counts changes still waiting for a decision.                                                            |
| Review Stories | Every entry, filterable and grouped by component, with the inspector: baseline, current render and diff side by side or overlaid, metrics, gate reasons, change regions; **Originals** (`O`) shows the two images with nothing drawn on them. `A` approves, `R` rejects, one entry at a time; with `approvals.byStory` on, **Approve story** approves every mode and state of the story that waits for a decision, in one batch; **Re-check** queues the entry again. A card with a render error, or a NEW entry not rendered yet, has its own **Re-check**. "Review N changes" starts a session over the changed (or new) entries with progress and a closing summary. |
| Coverage       | The integrity ledger: components and entries by status, with the safe repairs, and stale entries by component as a heatmap (a tile filters the table to that component and opens its entries)                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

A banner above every section (on the Overview, the errors card instead, while there are errors)
shows coverage errors, entries that need a first approval (counted on their own, with the queue
that approves them), orphaned baselines (with the command that moves
them aside), and **Run safe repairs** while there is something to repair. A check that is running
is shown, and one that failed (Storybook down, a broken index) shows its error until dismissed.
| Accessibility | axe violations per entry and per rule, new ones first |
| Runs | The last check's timing, past runs, and which entries changed in each |
| Diagnostics | Scenarios, calibration and benchmark results. Shown only when a report for them exists in the store; pxsig 0.2 does not produce those reports. |
| Help | The gate as configured, what each status means, keyboard shortcuts, commands |

The top bar links each section by its id in the URL hash: `overview`, `stories`, `integrity`,
`a11y`, `history`, `diagnostics` and `help`; the older `#scenarios`, `#calibration` and
`#performance` open Diagnostics.

With several projects, a switcher in the top bar picks one. A `/report/` that names no project
opens on the first project in `pxsig.workspace.json`'s `projects` and adds `?project=<name>` to its
URL, so a reload or a shared link keeps it; the API itself never picks one (below). URL
parameters:

| Parameter             | Meaning                                                          |
| --------------------- | ---------------------------------------------------------------- |
| `?project=<name>`     | The project to show                                              |
| `#inspect=<id>`       | Open the inspector on an entry                                   |
| `?embed=1&story=<id>` | The inspector alone, for one story (used by the Storybook panel) |

The dashboard ships prebuilt in the `pxsig` npm package. In a clone without a build, the API works
and `/report/` answers 404 with "the dashboard is not built (<folder>)", the folder relative to
the workspace, else `~/…` under the home folder.

A project can rebuild the dashboard on its own design system (`dashboard.ui`, `pxsig dashboard
build`: [ui/build-adapter.md](ui/build-adapter.md)). The server then serves that build while it is
current (newer than the adapter's files, same pxsig version); otherwise it serves the prebuilt one
and prints the command that rebuilds it. `PXSIG_DASHBOARD_DIR` names a dashboard folder outright;
a build there from another pxsig version (or one that records none) is not served either: the
prebuilt one is, with the `pxsig dashboard build --out` command.

## HTTP API

GET requests take `?project=<name>`; POST requests take a `project` field in the JSON body. Either
may be left out when the workspace has one project, or when the entry id or story id belongs to
exactly one project.

### Reading

| Request                                                           | Response                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /__pxsig/projects`                                           | `{ workspaceId, projects: [{ name, label, root, storybook, entries, integrity, error, locked }] }`: the workspace by its id (as in `/status`), each project's `root` relative to the workspace. No absolute path: it would name the user                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `GET /__pxsig/status`                                             | `workspaceId` (below), whether a check or repair is running, queue length, review decisions (without a rejection's reason: Storybook's origins read this answer), per-story status (each entry's verdict state, `new` for an entry with no baseline; `blocked: true` on an entry, and its story, that is `changed` with masks no approval passes; 0.7.8 and later) and per-story integrity across all projects, integrity summaries, the dashboard URL, and `approving`: `allowed` (whether this browser opened the dashboard link; never the session itself), `folder` (the workspace folder's own name, never a path) and `command` (how a person gets a new link there: the project's pxsig through its package manager, else `pxsig` from the PATH). No answer the dashboard reads carries an absolute path                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `GET /__pxsig/data?project=`                                      | One project's dashboard data: `versions` (pxsig, engine, UI contract) and `build`, the served dashboard build's identity (`pxsig`, `commit`, `dirty` and `changes`, the fingerprint of the uncommitted changes, for a build from a pxsig checkout, null for a release build, `designSystem` `{ commit, dirty }`, the `adapter`'s name, `builtAt`; no path; null when the build records none), the last check, history, review decisions (with a rejection's reason, `note`), the open rejections (`rejections`: `visual` and `a11y`, by entry id, each with `prompt`, the paragraph for an assistant the dashboard's Copy for an agent copies; below), `settings` (`rejections.note.ask`: whether Reject asks for a reason), integrity, image paths (`paths.rejected`: the rejection packets), and `react`: the React analysis' `status` (`compiler`: `ready`, `off`, `not-installed`, `bad-config`, `running`, `skipped` or `failed`; `renders`; `off`: where and which key turned it off; `missing` packages; `configWarning`; `error`; `held`: who holds the store when a run could not save; `stale`: source files changed since), the last `report` (`reports/react.json`, or a run kept in memory) and its `source` (`check`, `server`, `react-cli`) |
| `GET /__pxsig/integrity?project=`                                 | The project's ledger. `&story=<id>` for one story, `&component=` / `&status=` to filter, `&fresh=1` to recompute first. `/api/integrity` is the same.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `GET /__pxsig/gate-report?project=&id=&full=1&keepId=1&noImage=1` | The gate report of one entry, for an issue on hydrotik/pxsig ([gate-issues.md](gate-issues.md)): `{ text, url, trimmed, facts, image }`, `image` a PNG data URL (baseline, render and diff side by side; null with `noImage`). The story id is `entry-1` unless `keepId`; no path or user name. Writes nothing. 409 when there is nothing to report (no check, no baseline, a render error).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `GET /__pxsig/record-repair-plan?project=`                        | The [record repair](cli.md#record-repairs) plan: `{ project, plan }`, `plan` with `checked`, `mismatched`, `eligible` (each `{ id, file, record, image, why }`: `file` the baseline's sha256 when listed) and `ineligible` (each with `reasons`). Writes nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `GET /__pxsig/events`                                             | Server-sent events: `hello`, `data` (a report changed), `review` (a decision: `id`, `entry` or `a11y`; with `row` and `summary` when check.json was rewritten, `refetch` when more changed), `rejection` (an open rejection changed: `id`, `kind`, `record`, null once it closed), `check` (`running`, with `renders: true` for Measure renders; `progress` `{ done, total }`, at most four a second; `done`; `cancelled` `{ ids, done, total }`; `error`), `react` (`running` `{ trigger, files: { done, total }, cached }`, `done` `{ summary, ms }`, `skipped`, `error` `{ error }`), `integrity`, `watch`. A served project's Storybook (the addon) reads the stream without the reasons: it gets no `rejection` event, and a `review` event with `project` and `id` only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

`workspaceId` names the workspace the server serves: the first 16 hex characters of the SHA-256 of
its real path, so the path itself is not sent. Every port tries 6070 first, so a client can reach
another workspace's server there. The CLI, the MCP server and the Storybook addon compare the id
with their own workspace's and use only a server that matches: a server that names another
workspace counts as not running, and one that names none (pxsig 0.6 or earlier) is used only at an
address found for this workspace (`server.json`, the addon's `server` option). The CLI's message
says which server answered and why it was passed over. With `PXSIG_URL`, a mismatch is a warning
line and the server is used.

### Files

| Request                                             | Response                                                                                                                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /p/<project>/renders/latest/<id>.png`          | The latest render                                                                                                                                                   |
| `GET /p/<project>/renders/base/<id>.png`            | The baseline image, read out of the `.psig`                                                                                                                         |
| `GET /p/<project>/diffs/latest/<file>`              | Diff images                                                                                                                                                         |
| `GET /p/<project>/sig/<id>`                         | The `.psig` header, as JSON                                                                                                                                         |
| `GET /p/<project>/reports/rejected/<folder>/<file>` | A rejection packet's files (below). To the server's own origin only: a request another origin or site makes is refused (403), and the answer carries no CORS header |

### Writing

| Request                                                    | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /__pxsig/approve {id, batch?, reason?, kind?}`       | The latest render becomes the baseline: a `.psig` with the render as its image. The old baseline is snapshotted to `<store>/history/<batch>/`, the write logged in `approvals.ndjson` (without `reason`: it is kept beside the line's `ref` in `<store>/reports/decisions.ndjson`, only when `reports/` is git-ignored), and the a11y baseline follows the render. A NEW entry (no baseline yet) gets its first baseline, logged with `before: null`. A `batch` is kept only in pxsig's own shape (`BATCH_RE`: `pxsig approve apply` sends one per plan); any other, or none, gets the server's (`<time>-<via>`). The answer's `entry.batch` is the one logged. 409 when there is no latest render, or when the server does not hold the project's store lock. `kind`, when sent, is `colour`, `shape` or `masks` (the class `pxsig approve apply` gives each entry); any other value is refused (400), `record-repair` and `environment` included.                                                                                                                                                           |
| `POST /__pxsig/approve-story {story, reason?}`             | Approves every entry of the story that waits for a decision (each mode and state), as one batch: the dashboard's **Approve story**, a person's click. Refused (403) unless the project sets `approvals.byStory: true` ([configuration](configuration.md#keys)). Entries that pass, did not render, were rejected or are already approved are left out; the answer lists `approved`, `skipped` (with why) and the `batch`. Each approval is logged and undone like a single one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `POST /__pxsig/reject {id, note?}`                         | Records a rejection for the current result. `note`, the reason, is optional: one line of plain text, at most 280 characters (control characters and line breaks become spaces; nothing left is no reason). It opens the entry's rejection, which outlives the decision (below); a reject on an entry already rejected adds a new reason. While the store's `reports/` is not git-ignored the rejection opens with no note: the answer carries `notice` (`Note not kept: <store>/reports/ is not git-ignored. pxsig doctor shows the fix.`) and the decision `noteKept: false`. 409 when the entry's masks block it (`masksBlocked`): no decision, approve, reject or an a11y one, is recorded on such an entry; the answer says the author fixes it, and how. From the MCP's token, a reject of an entry a person approved is refused (403, "rejecting an approval needs a person: use the dashboard"): an unreview of that rejection would then remove the approval's record from `review.json` (the baseline and the log untouched): the entry would wait for a decision again, without its one-click undo. |
| `POST /__pxsig/a11y-accept {id}`                           | Puts the entry's current axe violations on its accepted list (`<store>/a11y.json`), logged in `<store>/a11y-decisions.ndjson`. 409 when the last check has no axe results for it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `POST /__pxsig/a11y-reject {id, note?}`                    | Marks the entry's violations for a fix, with an optional reason as `reject`; the accepted list is unchanged. From the MCP's token, one over a person's accept is refused (403, "rejecting an accept needs a person: use the dashboard").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `POST /__pxsig/a11y-unaccept {id, rule?}`                  | Takes `rule` (or every rule) off the entry's accepted list and marks its row's violations new in `check.json` at once; logged. 409 when the rule is not on the list. A `rule` sent is one rule id: letters, digits, `_` and `-` are kept, and one with nothing left (or not a string) is refused (400, "bad rule"); with no `rule`, every rule goes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `POST /__pxsig/a11y-prune {plan, batch, reason?}`          | `pxsig a11y --prune` after the person typed the phrase: takes the plan's rules off the accepted lists, logs one `action: "prune"` line per entry, updates the report rows, and tells the dashboard. A `batch` not in pxsig's own shape is replaced by the server's (`<time>-prune`); the answer's `batch` is the one logged. The CLI's token only. 409 when `a11y.json` changed since the plan was made; 400 for a malformed plan.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `POST /__pxsig/a11y-unreview {id}`                         | Clears the accessibility decision and closes its open rejection; after an accept it restores the previous accepted list (logged) and recounts its row's new violations against the restored list, while `a11y.json` still holds exactly the list the accept wrote; otherwise it leaves the list, and the answer's `notice` says so (a record from an earlier pxsig, without that list, restores as before). Accessibility decisions live in `reports/a11y-review.json`; like visual ones, the entry's next check drops them, except an accept while `a11y.json` still holds the list it wrote and the render has no violation off it ([Guards](#guards)).                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `POST /__pxsig/unreview {id}`                              | Clears the decision and closes the entry's open rejection. For an approval it also restores the previous baseline from that approval's snapshot (a first baseline moves to trash/) and its a11y baseline (while `a11y.json` still holds exactly the list the approval wrote; otherwise the answer's `notice` says it was left; a record from an earlier pxsig, without that list, restores as before), logged as an undo; 409 when the baseline file is neither the approved bytes nor the old ones (written since, outside pxsig): it is left as it is.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `POST /__pxsig/check {ids? \| story? \| stories? \| all?}` | Queues renders and engine checks; answers 202 with the queued ids. Results merge into `check.json`, and its `generatedAt` moves (`fullCheckAt` keeps when every entry was last checked together). A name the manifest does not have is registered first when Storybook is healthy (no signature: NEW, logged in `repairs.ndjson`); the answer lists those entries in `registered`, and each name that could not be registered in `skipped` with why. Without a project, the check is split across the projects that own the ids.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `POST /__pxsig/check {ids, since? \| changed?, react?}`    | The check compared with a git ref (`since`) or workspace-relative files (`changed`), as `pxsig check --since` / `--changed` hands it over: while the entries render, the server runs the React Compiler analysis against the merge base (not with `react: false`) and writes `affected`, `react` and the history line's `react` counts as the check without a server does. The ref must be a commit in the workspace's repository and may not start with `-` or hold spaces or control characters; files must be relative paths inside the workspace. Otherwise 400, and nothing is queued. Queued checks are batched by what they compare with: each run takes the checks queued with one ref (or one set of files), or with neither, so it compares with the ref they asked for.                                                                                                                                                                                                                                                                                                                            |
| `POST /__pxsig/check {ids, renders: true}`                 | Measure renders: the same check, counting React renders in that run, also with `react.renders` off (never when React is off). Needs the dashboard link (below). The rows rendered carry `renders` with `at` (when) and `prev` (the counts of the row they replaced).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `POST /__pxsig/check/cancel {project}`                     | Stops the running check: the entries rendered by then are checked and recorded, the others keep their last results; the `check` event is `cancelled`. Needs the dashboard link; 409 when no check is running.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `POST /__pxsig/gate-report/self-check {id}`                | Report to pxsig's self-check: a dry re-render. The entry is rendered into a temporary folder and judged against its baseline as a check judges it, but nothing in the store changes: not its render, not `check.json` or the history, and never a review decision. Answers `state`: `differs` (still fails the gate, with `reasons`), `passes`, `error` or `not-checked` (with `error`, no path). Decides nothing: no dashboard link needed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `POST /__pxsig/react/analyse {project}`                    | Runs the React Compiler analysis now (compared with `main`; no browser; writes only `reports/react.json`, and only as the store lock's holder). Needs the dashboard link; answers 202; 409 when React or the compiler analysis is off, the packages are not installed or a value is bad. The server also runs it after its startup integrity pass and, with `--watch`, after a code edit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `POST /__pxsig/react/skip {project}`                       | Stops the running analysis; nothing is written. Needs the dashboard link.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `POST /__pxsig/rejection-dismiss {id, kind}`               | Closes the entry's open rejection (`kind`: `visual` or `a11y`) after a re-check, with no decision: the reason no longer applies. A person's only (the MCP's token is refused). 404 when none is open; 409 while the entry is still rejected (undo that instead).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `POST /__pxsig/record-repair {items}`                      | Repair baseline records: `items` is `[{ id, file }]`, the eligible entries the page listed with their `file` sha256. A decision: the dashboard link's cookie (or the CLI's token), never the MCP's. Lists again and writes only the items still eligible with the same bytes, each snapshotted and logged with `kind: "record-repair"`; answers `batch`, `repaired` (ids) and `notWritten` (`{ id, why }`). 400 for a malformed item, 409 while a check or repair runs or when the server does not hold the store lock.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `POST /__pxsig/repair {apply?, only?, stale?}`             | The safe repairs: the plan, or with `apply: true` the result. Never prunes. `stale: true` also re-checks stale verdicts. The steps that write baseline files (`restore-baseline-image`, `convert-legacy`) need a person, as a decision does: the dashboard link's cookie or the CLI's token. Without one they are planned with `blocked` saying so, and the other steps run; a request with `apply: true` whose `only` names one of them is refused (403, "repairs that write baseline files need a person: …"; a page of the server's own without the link gets "repairs that write baseline files need the dashboard link: …", `code: "needs-dashboard-link"`). The MCP's token is not a person. A Storybook origin may not post it at all (see Origin below).                                                                                                                                                                                                                                                                                                                                              |

A new verdict for an entry drops its review decision, except a person's approval or accept whose
bytes are unchanged and whose render still passes ([Guards](#guards)). A rejection's reason stays:
the entry's **open rejection** (`<store>/reports/rejections.json`, `visual` and `a11y` by entry id:
when it opened, the reasons, newest first (at most 20, always with a person's newest), `person:
true` once a person rejected it, and the checks since) lasts until the entry passes a check (or, for
accessibility, has no new violations), a person approves it or accepts its violations, the rejection
is undone (`unreview`), a person dismisses the reason (`rejection-dismiss`), or the entry leaves the
manifest. While it is open it has a **rejection packet**, `<store>/reports/rejected/<id>/`
(`<id>.a11y/` for accessibility; [configuration.md](configuration.md#rejections)): written after the
reject's answer, refreshed after each check of the entry, removed when the rejection closes and, for
any left over, at the server's start. When it is written, a `rejection` event carries the record
with `packet` (store-relative); while `reports/` is not git-ignored none is, and the record's
`packetError` says why. `<store>/reports/rejections.ndjson` logs each event (`rejected`, `note`,
`checked`, `closed` with how). Both files are in the store's git-ignored `reports/`: the reason is
never committed. A note is kept only when git leaves `reports/` out (asked only for a reject with a
note, never blocking); otherwise the rejection opens all the same with `note: null`. Each decision
also carries an opaque reference (`ref`: random, with no time, host, user or entry in it), kept in
the decision files and in `approvals.ndjson` and `a11y-decisions.ndjson` lines; nothing sends it
anywhere. Those two logs are committed and carry no reason: a `reason` sent with `approve`,
`approve-story`, `a11y-accept` or `a11y-prune` (one line, at most 500 characters) goes to
`<store>/reports/decisions.ndjson`, one line per `ref`, and only when the store's `reports/` is
git-ignored; otherwise it is not kept and the decision goes through all the same. The server asks
git only for a decision with a reason (the dashboard sends none), and never blocks on it. An undo
through `unreview` logs `undo: { in: "dashboard", from: "snapshot" }`.

A new verdict for an entry drops its review decision, except a person's approval or accept whose
bytes are unchanged and whose render still passes ([Guards](#guards)). An approval marks the entry's
row in `check.json` (`approved: { at, batch }`) until then, so `summary.failed` leaves it out; an
undo clears the mark. `summary.changed` counts only real changes waiting for a decision. Ids must
match the entry id pattern in [spec.md](spec.md#entry-id); others get 400.

### Guards

- **Decisions need a person.** `approve`, `approve-story`, `reject`, `unreview`, the `a11y-*`
  routes, `rejection-dismiss` and `record-repair` need the dashboard link (in a browser) or the
  CLI's file token (`pxsig approve apply`, `pxsig a11y --prune`), or they are refused (403,
  "approving needs a person: use the dashboard or `pxsig approve` in a terminal"; a browser without
  the link gets "approving here needs the dashboard link", `code: "needs-dashboard-link"`). The
  MCP's token is accepted on `reject`, `unreview`, `a11y-reject` and `a11y-unreview` only (below).
  `a11y-prune` takes the CLI's token only: the dashboard has no prune, and a request with the link
  is refused (403, "pruning accepted rules needs a person at a terminal: run `pxsig a11y --prune`").
- **Repairs that write baseline files need a person.** `repair`'s `restore-baseline-image` and
  `convert-legacy` steps write `.psig` files: they run only with the dashboard link or the CLI's
  token, and are planned blocked otherwise (see `POST /__pxsig/repair` above).
- **The runs a person starts from the dashboard need the link too.** React's Analyse and Skip,
  Measure renders (`check` with `renders: true`) and Cancel (`check/cancel`) decide nothing, but
  they replace results or stop work a person started: without the link's cookie they are refused
  (403, "this needs the dashboard link", `code: "needs-dashboard-link"`). A plain `check` is
  unchanged.
- **The dashboard link.** `pxsig serve` prints `<url>/report/#ticket=<t>` when a person started it
  at a terminal (no assistant's marker, not in the background; [agents.md](agents.md#markers)), and on macOS opens it; `pxsig serve
  --link`, run by a person at a terminal, prints a new one from the running server (`--link --open`
  also opens it, as the start does; `--link --copy` also copies it to the clipboard and says so). The
  copy is opt-in: any program on the computer, an assistant included, can read the clipboard, while
  the printed link reaches only the person at the terminal; the ticket works once and expires, so
  what the clipboard holds stops working soon. The ticket is single use, with 5 minutes to access it;
  there is no limit on deciding after that. The page trades it at `POST /__pxsig/session` (its own
  origin only) for a cookie `pxsig_link_<port>` that scripts cannot read and other sites cannot send
  (`HttpOnly; SameSite=Strict`), valid until the server stops, and takes it out of the address bar.
  No token is ever in a page: a script fetching the page, with any headers, gets nothing to decide
  with. Reading, checks and the repairs that write no baseline file need no link, so bookmarks work as before; only the first
  approve, reject or accept in a tab without the link shows how to get it. The Storybook panel is a
  frame inside Storybook's page; the browser sends the cookie there only when Storybook is on the
  same site (another port of the same host), so its decisions always go through a small window of
  the server's own (`/report/?decide=1`), which posts the decision with the cookie and closes.
- **File tokens.** The server makes two at random each time it starts. The CLI's goes into
  `node_modules/.cache/pxsig/serve-<port>.token` (mode 0600, removed on exit; on Windows into the
  user's own `%LOCALAPPDATA%\pxsig\tokens\<workspace>\`, see
  [platforms.md](platforms.md#what-pxsig-keeps-on-this-machine)), which `pxsig approve apply` reads
  after its person-at-a-terminal check. The MCP's goes into `serve-<port>.mcp.token` (also 0600) and
  is accepted only on `reject`, `unreview`, `a11y-reject` and `a11y-unreview`. Its unreview of an
  approval, an accept or a rejection a person made (or gave a reason for) is refused (403), and so
  is its reject or a11y-reject of an entry a person approved or accepted (403, "rejecting an
  approval needs a person: use the dashboard", "rejecting an accept needs a person: use the
  dashboard"): an agent may ask for attention, add its own reason (kept as `via: mcp`, an
  assistant's) and clear its own rejections, never accept, undo a person's acceptance, put its
  rejection in place of a person's approval or accept, or clear a person's rejection. Its reasons
  never push a person's out of an open rejection (the person's newest reason is always among the 20
  kept), so a rejection a person made stays a person's. A re-check, which needs no token, keeps a
  person's approval in `review.json` while the entry's baseline still holds the approved bytes (the
  record's `after`, their sha256) and the new render passes against them, and an accept in
  `a11y-review.json` while `a11y.json` holds its list (its `after`) and axe found nothing off it. An
  approval goes when the render fails, is flaky (passed on a retry) or errors; an accept goes when
  the render errors or has a violation off its list; a check without accessibility results leaves
  it. A drifting render passes, so it keeps an approval. A re-check that drops the record (for an
  approval a failing, flaky or erroring render; for an accept a render error or a violation off its
  list) can be caused by the MCP: a check, the MCP's `pxsig_check` included, renders
  `storybook.staticDir` when nothing answers at `storybook.url`, and that build may be stale; a
  story may also render differently between runs. After that the MCP's reject is accepted. The
  baseline, `a11y.json` and the approval log stay; `pxsig approve undo <batch>` restores the old
  baseline (with the server stopped: it takes the store's lock), and an accept's list stays until a
  person changes it (the dashboard's unaccept, `pxsig a11y --prune`). A later write of
  byte-identical bytes by a different decision keeps the record. Every other decision on the entries
  a check renders goes, as before (a rejection, an accept an earlier pxsig recorded without
  `after`); an accessibility decision only where the check has axe results or a render error
  (`--no-a11y` leaves every accessibility decision, a rejection included). That entry's new verdict
  waits for a decision. `pxsig check` applies the same rule to the entries it renders and leaves the
  others' records; it also drops the records of entries no longer in the manifest (not with
  `--suite`, whose manifest is not the main one), which the server's check leaves. A check (the
  server's, or `pxsig check` without `--update`) writes no baseline and no accepted list, and adds
  no line to `approvals.ndjson` or `a11y-decisions.ndjson`; an open rejection stays until the entry
  passes. A server check starts rendering once the decisions already under way have finished (an
  approval awaiting its capture), and writes the review files after them. An undo after a re-check
  that kept the approval queues one more check of the entry, against the baseline it restored; until
  it finishes, approving the entry again answers 409. The re-check needs a reachable Storybook;
  until it runs, the entry's row still shows the result against the approved baseline. That undo
  puts back the accepted list from before the approval only while `a11y.json` still holds exactly
  the list the approval wrote: any change since (an accept, an unaccept, a prune) stays, and the
  answer's `notice` says so; an accept's undo does the same with the list the accept wrote. A
  request carrying a file token with browser headers (`Origin`, `Sec-Fetch-Site`) is refused. An
  agent posting to the server with `curl` or `fetch` has none of them. The token decides `via` in
  `approvals.ndjson`, `a11y-decisions.ndjson` and on rejections in `review.json` /
  `a11y-review.json` (`dashboard` for the link, `cli` or `mcp`); a `via` in the body is ignored.
  `check` needs no token, nor do the repairs that write no baseline file: the CLI and the MCP use
  them, the Storybook addon only `check`; none of them approves.
- **Origin.** A POST with an `Origin` header is refused (403) unless it is the server's own origin
  or, for `check` only, the origin of a served project's Storybook (with `localhost` and
  `127.0.0.1` both accepted): every other write from a Storybook is refused (403,
  "cross-origin"). The dashboard link's cookie counts only on a request from the server's own
  origin (`Sec-Fetch-Site: same-origin` when sent, and no `Origin` or the server's own), since a
  Storybook on another port of the same host is the same site and its pages get the cookie. A POST whose `Sec-Fetch-Site` is not `same-origin` is refused on
  the same terms. CORS headers are sent only to those Storybook origins, and only on the three
  routes the Storybook addon uses (`GET /__pxsig/status`, `GET /__pxsig/events`, `POST
  /__pxsig/check`), and never allow `x-pxsig-token`: a Storybook page cannot read
  `/__pxsig/data`, which holds the reviewers' reasons. The dashboard page may be framed only by the server and those Storybooks
  (`Content-Security-Policy: frame-ancestors`).
- **Host.** Any request whose `Host` is not `127.0.0.1`, `localhost` or `[::1]` on the server's
  port is refused (403), so a page that rebinds its own name to 127.0.0.1 gets nothing.
- **Page headers.** Dashboard pages carry a `Content-Security-Policy` (scripts, data and fonts
  from the server only, `object-src 'none'`, `frame-ancestors` as above) and every response
  `X-Content-Type-Options: nosniff`.
- **Compression.** The dashboard's own files (its script, styles and page) and the JSON answers
  of 1 KiB or more are sent gzipped when the request's `Accept-Encoding` allows it, with
  `Vary: Accept-Encoding`. A project's store files (`/p/<project>/…`: renders, diffs, their pages,
  baseline headers, rejection packets) are always sent as they are, so their Content-Length is the
  file's size (the inspector shows it), and images, fonts and the event stream are never
  compressed. A file's gzipped bytes are kept by path and modification time (32 MiB at most); JSON
  answers are compressed per request and never kept. The `dashboard check` server does the same.
- **What this is not.** The link and the tokens are a guard, not authentication: a process running
  as you can read the token file. They stop an agent or a script from approving by posting to the
  server or reading the page, and a web page from posting to it at all; who approved what is in the
  log and in the pull request that commits it.
- **Storybook health.** Before rendering, a check fetches Storybook's index. When it is unreachable
  or broken, nothing is rendered or recorded, and the `check` event carries a setup error (the
  dashboard shows it). When three or more renders, and at least half, hit Storybook's error page,
  the run is dropped the same way; one or two such renders (a story checked alone that throws)
  are recorded as render errors.

## Static report

```bash
pxsig report [--project ui] [--out dir]
```

Writes one project's dashboard into a folder that opens from disk (default
`<store>/reports/site/`): the app, the data inlined, latest renders, diffs, and the baseline
images taken out of the `.psig` files. Review actions are not available in a static report, and it
carries no rejection reasons (they belong to the live session). Use it as a CI artifact.
