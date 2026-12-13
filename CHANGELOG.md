# Changelog

All notable changes are listed here. The format follows Keep a Changelog, and versions follow
semantic versioning.

## Unreleased

## 0.7.8 - 2026-12-12

A patch that guards a person's decisions and adds Mark reviewed. An assistant can no longer reject
a person's approval or accept, a re-check keeps a person's approval or accept while the baseline
holds the approved bytes and the render passes, a project's Storybook may post only a check, and
the repairs that write baseline files run only for a person. In the dashboard, **Mark reviewed**
clears an unreviewed baseline that passes; an entry last checked before 0.7.8 is re-checked once
before it can be marked. `pxsig check --full` beside the server refuses the flags and variables
the server's check would drop, shows its steps as it runs, and counts new entries and render
errors on their own. An environment re-take (`--update --kind environment`) compares first,
writes only the entries that pass, and keeps the review of the baselines it replaces. The
dashboard's record repair opens in Review Stories, where each eligible entry opens the inspector,
and queues a re-check of what it repaired. `pxsig browser start` picks a release image with the
project's Playwright major.minor. `pxsig doctor` and `check` no longer re-hash a baseline whose
file's size, times and inode are unchanged. The shipped dashboard is compiled with the React
Compiler. `pxsig browser start --platform linux/amd64` lets an arm64 machine such as Apple
silicon render with the amd64 browser CI uses, emulated.

### Upgrading from 0.7.7

- **`pxsig browser start` picks an image that exists.** For an image dispatched by hand for this pxsig, pass `--image ghcr.io/hydrotik/pxsig:<pxsig>-pw<version>`.
- **`pxsig check --full` beside the server refuses what the server's check would drop.** A script that passes these flags with the server running stops the server first, or drops the flags; with `env.strict`, `PXSIG_STRICT_ENV` or a gate variable the engine reads set, run the full check with the server stopped, or unset it.
- **The repairs that write baseline files need a person.** Run `pxsig doctor --repair --apply` yourself in a terminal, or use Run safe repairs in the dashboard, for missing baseline images and legacy baselines. Until a person does, `missing-baseline-image` (an error) stays, so `pxsig doctor --ci` in CI fails on it where a CI repair used to restore the image. A CI job that ran the repairs still registers and re-checks; drop `restore-baseline-image` and `convert-legacy` from any `--only`.
- **The server refuses to approve an entry that passes.** Nothing to do in the dashboard. A script that approved a passing entry to refresh its baseline runs `pxsig check --update` for it instead; a baseline no person approved is cleared with Mark reviewed.
- **An assistant's reject of an entry a person approved or accepted is refused.** Ask the person to undo the approval in the dashboard (Undo restores the old baseline), and to reject the change too if it should stay flagged.
- **`pxsig approve undo` and the dashboard's undo refuse a baseline changed since.** Put the approved bytes back (for example git checkout the .psig) and undo again, or keep the current file and approve it instead of undoing.
- **`pxsig doctor --repair --apply` at a terminal stops when the server left no token file.** Restart pxsig serve, then run it again.
- **CORS headers only on the routes the Storybook addon uses.** Nothing to do for the Storybook addon: it reads only those routes and event names; a Storybook page that read other routes reads them from the dashboard instead.
- **`record-repair` is no longer accepted as an approval's kind.** Nothing to do for the dashboard and `pxsig approve apply`: they send no other kind; a script that posts its own `kind` sends one of the three, or none.
- **`POST /__pxsig/a11y-unaccept` refuses a `rule` that is not a rule id.** Nothing to do for the dashboard: it sends a rule id or no rule; a script leaves `rule` out to take every rule off.
- **`pxsig manifest` takes the store lock.** Stop `pxsig serve` (or wait for the check) before `pxsig manifest`; a story the server should check without a new manifest can be named to `pxsig check <story id>`, which registers it.
- **The check's summary line counts new entries and render errors on their own.** A script that reads the count before `changed` from the `[check]` line and expects it to include new entries and render errors adds the `new` and `errors` counts, or, for a check of every entry, reads `summary.failed` from `check.json`; one that matches ` CHANGED <id>` also matches ` NEW <id>` and ` ERROR <id>` (the kind is padded to 7 characters).
- **Undoing an approval a re-check kept queues one more check of the entry.** Nothing to do; with Storybook down, re-check the entry once it is up, then approve it again if needed.
- **`pxsig check --update --kind environment` writes only what passes, and keeps its review.** Approve the changed entries in the dashboard first; the re-take then writes the ones that pass. An entry it names as not re-taken needs a decision in the dashboard. Baselines re-taken before 0.7.8 stay unreviewed (their lines cannot show they passed): review them from the "Unreviewed" tile in the dashboard's Coverage view.
- **Mark reviewed needs a check made by 0.7.8.** A check row from before 0.7.8 records no `baselineSha256`, so Mark reviewed refuses the entry ("its last check did not compare this baseline (written since, or checked
  before 0.7.8); re-check it first") until it has been re-checked once after the upgrade.
- **State names, mode names and actions are checked: a warning for now.** Rename such states and modes, and fix such actions, before 0.8.0. A renamed state, or a renamed mode other than the default mode, gives its entries new ids, which arrive NEW for a person to approve; the old baselines are left without an entry, and `pxsig doctor` lists them as orphaned.
- **`pxsig projects`, `pxsig setup --json` and `pxsig manifest --json` no longer print absolute paths.** A script that read an absolute path from these fields resolves it from the workspace root, the folder that holds `pxsig.workspace.json` (or, without one, `pxsig.config.json`).
- **The dashboard's record repair opens in Review Stories, and re-checks what it repaired.** A script that clicks "Repair baseline records" clicks "Review records to repair", then "Repair `<n>` records"; nothing else to do.
- **Storybook's sidebar shows a story with no baseline as new, one blocked by masks as an error, and each story as its worst entry.** Nothing to do with the addon of the same release. A client of `/__pxsig/status` now sees `new` for entries and stories without a baseline (where it read `changed`); `rejected` for a story where it read `changed`; `skipped` for a story whose entries a check without the server all left out, none with a review decision (where it read `pass`); and `blocked: true` on entries and stories.
- **Nothing to do:** `POST /__pxsig/a11y-prune` takes the CLI's token only; The quick check says what the server does not apply; `pxsig_review` sends a repeated id once, and its error names the id; An open rejection records `person: true` once a person rejects; An assistant's refusals name the dashboard where no terminal command does it; A re-check keeps a person's approval or accept while its bytes are unchanged and the render still passes; A server check waits for the decisions already under way; An accept's undo recounts its row, and leaves a list changed since; An open rejection keeps a person's newest note and newest reason past the newest 20; A check without axe results leaves every accessibility decision; `pxsig check` keeps the decisions on the entries it did not render; A project's Storybook may post only a check; `pxsig check --full` shows its steps as it runs; check.json records the gate for Help; Stopping `pxsig serve` finishes a rejection's packet first.

### Breaking changes

- **The server refuses to approve an entry that passes.** `POST /__pxsig/approve` on an entry
  whose last check passed, with no change and not new, now answers 409 `<id> passes: nothing to
  approve`, and writes nothing. Before, it wrote the entry's latest render over its baseline: the
  dashboard's A key did this on a passing entry whose Approve button was disabled. `pxsig approve
  plan` already refused such an entry.
  To update: nothing to do in the dashboard. A script that approved a passing entry to refresh its
  baseline runs `pxsig check --update` for it instead; a baseline no person approved is cleared
  with Mark reviewed.
- **`pxsig browser start` picks an image that exists.** Without `--image` it named the tag from the
  project's exact Playwright version (`<pxsig>-pw1.58.0`), for which no image is built unless that
  exact version is in the list the image workflow builds. It now picks the built version with the
  project's Playwright major.minor (Playwright needs only that to match a browser server), the
  highest patch when several, from the list that now ships in the package
  (`src/lib/playwright-versions.json`, moved from `docker/`). When no built version has that
  major.minor, it exits 2: `pxsig <v>'s release images have no Playwright <major.minor> (this
  project resolves …); they have Playwright …. Use one of those in the project, or pass --image
  <tag> (docs/container.md)`. `--image` still overrides
  ([container.md](docs/container.md#mode-ii-only-the-browser-in-the-container)).
  To update: for an image dispatched by hand for this pxsig, pass
  `--image ghcr.io/hydrotik/pxsig:<pxsig>-pw<version>`.
- **`pxsig check --full` beside the server refuses what the server's check would drop.** When the
  pxsig server holds the store, the full check hands the run to it, and that run used to drop,
  without a word: `--out`, `--sarif`, `--no-a11y`, `--retries`, `--concurrency`, `--link-base`, the
  configuration flags (`--storybook-url`, `--storybook-static`, `--storybook-config`, `--grid`,
  `--min-cell-px`, `--settle-ms`, `--browser`, `--no-text`), strict env (`--strict-env`,
  `env.strict`, `PXSIG_STRICT_ENV`), whose refusal never ran, and the gate variables
  `PXSIG_THRESHOLD`, `PXSIG_MIN_SSIM`, `PXSIG_MAX_CHANGED_PCT`, `PXSIG_MAX_EDGE_PCT` and
  `PXSIG_MIN_CELLS` when set to a value the engine reads (one it ignores, such as `lots`, is ignored
  here too), which the server's engine reads from its own environment, not this one. Each now
  refuses (exit 2, nothing queued), as `--update` and `--suite` already did, and, `--update`,
  `--suite` and `--no-server` aside (each named alone, as before), every refusal is named at once,
  each with what to do, for example `<the server>: --sarif, PXSIG_THRESHOLD cannot run beside it.
  Run without --sarif; unset PXSIG_THRESHOLD, or stop the server and run again.` With the env gate
  on warn, strict env is a note instead (`[check] env (warn mode): … is not applied beside the
  server`), as it would be a warning without a server. `PXSIG_STORYBOOK_URL`, `PXSIG_GRID`,
  `PXSIG_BROWSER_WS` and `PXSIG_PLAYWRIGHT` set in the environment, and `PXSIG_TEXT=off`, are named
  in a note (`[check] not applied beside the server: …`): the server renders with the configuration
  it started with. So is React off from `--no-react` or `PXSIG_REACT=off`: the server's render
  counting follows its own configuration, and with `--since` or `--changed` only that comparison's
  compiler analysis is turned off ([cli.md](docs/cli.md#pxsig-check---full)).
  To update: a script that passes these flags with the server running stops the server first, or
  drops the flags; with `env.strict`, `PXSIG_STRICT_ENV` or a gate variable the engine reads set,
  run the full check with the server stopped, or unset it.
- **The repairs that write baseline files need a person.** `restore-baseline-image` and
  `convert-legacy` write `.psig` files, so they now run only for the dashboard's **Run safe
  repairs** (with the dashboard link) or `pxsig doctor --repair --apply` run by a person at a
  terminal (stdin and stdout a terminal, `CI` not set, no assistant's marker). Anywhere else (the
  MCP's `pxsig_doctor`, CI, a script without the CLI's token, `POST /__pxsig/repair` without the
  link's cookie or the CLI's token) they are planned blocked with the reason, and the other steps
  run. Naming one in `--only` with `--apply` exits 3 in the CLI, and `pxsig_doctor` refuses it
  with an error; the server answers 403 to a request with `apply: true` whose `only` names one
  ([integrity.md](docs/integrity.md#repairs)).
  To update: run `pxsig doctor --repair --apply` yourself in a terminal, or use Run safe repairs in
  the dashboard, for missing baseline images and legacy baselines. Until a person does,
  `missing-baseline-image` (an error) stays, so `pxsig doctor --ci` in CI fails on it where a CI
  repair used to restore the image. A CI job that ran the repairs still registers and re-checks;
  drop `restore-baseline-image` and `convert-legacy` from any `--only`.
- **An assistant's reject of an entry a person approved or accepted is refused** (403, "rejecting
  an approval needs a person: use the dashboard", "rejecting an accept needs a person: use the
  dashboard"; see Security).
  To update: ask the person to undo the approval in the dashboard (Undo restores the old
  baseline), and to reject the change too if it should stay flagged.
- **`pxsig approve undo` and the dashboard's undo refuse a baseline changed since.** An entry whose
  baseline file is neither the bytes the batch approved nor the ones it replaced (written since,
  outside pxsig) is refused ("the baseline changed after this batch: not restoring it"; the
  dashboard's undo answers 409, as docs/server.md said); before, the snapshot was written over it.
  A snapshot whose batch logged no line for the entry is restored only for an approval a crash cut
  short (what `pxsig approve verify` lists as interrupted), or when the baseline file is gone; the
  bytes that crash wrote are not recorded, so an edit made after it is not detected.
  To update: put the approved bytes back (for example git checkout the .psig) and undo again, or
  keep the current file and approve it instead of undoing.
- **`pxsig doctor --repair --apply` at a terminal stops when the server left no token file.**
  Through a running server, a person at a terminal sends the server's CLI token so the repairs
  that write baseline files can run; when that file is missing and the run could include one of
  them (`--only` empty or naming one), it now stops (exit 2) with "no token file from the pxsig
  server at <url> (it writes one when it starts): restart pxsig serve, then run this again".
  To update: restart pxsig serve, then run it again.
- **A project's Storybook may post only a check.** From a served project's Storybook origin the
  server now accepts `POST /__pxsig/check` and refuses every other write (403, "cross-origin"), and
  the dashboard link's cookie counts only on a request from the server's own origin (see Security).
  To update: nothing to do for the Storybook addon: it posts only checks.
- **CORS headers only on the routes the Storybook addon uses.** A served project's Storybook gets
  CORS headers on `GET /__pxsig/status`, `GET /__pxsig/events` and `POST /__pxsig/check` only, and
  its event stream carries no `rejection` events and only `project` and `id` on `review` events
  (see Security).
  To update: nothing to do for the Storybook addon: it reads only those routes and event names; a
  Storybook page that read other routes reads them from the dashboard instead.
- **`record-repair` is no longer accepted as an approval's kind.** `POST /__pxsig/approve` takes a
  `kind` of `colour`, `shape` or `masks` (what `pxsig approve apply` sends), or none, and refuses
  any other (400); `pxsig check --update --kind record-repair` exits 2 (other words stay
  accepted). Before, any short word was logged as the line's kind, and a line with
  `kind: "record-repair"` is read as a record repair (see Security).
  To update: nothing to do for the dashboard and `pxsig approve apply`: they send no other kind; a
  script that posts its own `kind` sends one of the three, or none.
- **`POST /__pxsig/a11y-unaccept` refuses a `rule` that is not a rule id.** A `rule` with nothing
  left once characters other than letters, digits, `_` and `-` are dropped (or one that is not a
  string) is refused (400, "bad rule"). Before, such a rule took every rule off the entry's
  accepted list.
  To update: nothing to do for the dashboard: it sends a rule id or no rule; a script leaves `rule`
  out to take every rule off.
- **`POST /__pxsig/a11y-prune` takes the CLI's token only.** The dashboard has no prune; a request
  with the dashboard link's cookie is now refused (403), as the a11y-prune row of docs/server.md
  already said (its Guards section said otherwise).
  To update: nothing to do: `pxsig a11y --prune` sends the CLI's token.
- **`pxsig manifest` takes the store lock.** It wrote the manifest without it, so it could rewrite
  the manifest while the pxsig server or a check was using the store. It now writes under
  `<store>/reports/.lock`, like `check`, `migrate --apply` and `doctor --repair --apply`: while
  another writer holds the lock, it names the holder, writes nothing and exits 2. When the holder's
  heartbeat stopped more than 10 minutes ago, a person at a terminal may type `TAKE OVER`; without a
  person it exits 3, and when the phrase is not typed, 1; when its own lock is taken over while it
  reads the stories, it writes nothing and exits 2
  ([cli.md](docs/cli.md#pxsig-manifest---suite-name)).
  To update: stop `pxsig serve` (or wait for the check) before `pxsig manifest`; a story the server
  should check without a new manifest can be named to `pxsig check <story id>`, which registers it.

### Behaviour changes

- **The quick check says what the server does not apply.** When the quick check (`pxsig check
  <ids>`, `pxsig_check`) falls back to the full check while the server holds the store (the server
  did not answer where it looked), the run is handed over as before, and its log says what is not
  applied there, before the hand-off and again after the result lines, so the log's last lines
  (`log`) hold it: strict env from `env.strict` or `PXSIG_STRICT_ENV` (`[check] env: …` or, with the
  env gate on warn, `[check] env (warn mode): … is not applied beside the server`), the gate
  variables, React off from `PXSIG_REACT=off`, and `PXSIG_STORYBOOK_URL`, `PXSIG_GRID`,
  `PXSIG_BROWSER_WS`, `PXSIG_PLAYWRIGHT` or `PXSIG_TEXT=off` when set (`[check] not applied beside
  the server: …`). A repair's re-check hands over the same way, but its log is not shown. Only this
  fallback reports them: when the server answers where the quick check looks, the check is posted to
  it directly, with no such lines.
  To update: nothing to do: the run is handed over as before, and only its log says more.
- **`pxsig check --full` shows its steps as it runs.** The full check (also `--update`,
  `--suite`, `--modes`) used to print nothing while it rendered, for minutes on a large project. It
  now prints each step on stderr: Storybook, the browser (`Browser ready · chromium <version>`),
  rendering with a bar, the count and the entry it is on, writing baselines under `--update`, the
  comparison with baselines, each retry, and the report. On a terminal each step is one line with
  a spinner, then `✓` or `✗` and its time (`m:ss` from a minute); in CI, a pipe or under a coding
  assistant (`plain`), one line at a step's start and one with its time at its end (`: failed`
  when it failed), with no colour codes or redraws; with `--json`, nothing. Progress output does
  not change the `[check]` lines on stdout, the reports or the exit codes
  ([cli.md](docs/cli.md#pxsig-check---full)).
  To update: nothing to do; a log that reads the check's stderr sees the new step lines.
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
  reports and `summary` in `check.json` as they were ([cli.md](docs/cli.md#pxsig-check---full)).
  To update: a script that reads the count before `changed` from the `[check]` line and expects it
  to include new entries and render errors adds the `new` and `errors` counts, or, for a check of
  every entry, reads `summary.failed` from `check.json`; one that matches `  CHANGED <id>` also
  matches `  NEW     <id>` and `  ERROR   <id>` (the kind is padded to 7 characters).
- **`pxsig_review` sends a repeated id once, and its error names the id.** `pxsig_review`'s error
  now reads `<id>: <the server's refusal>` (with `; done before it: <ids>` when any were).
  To update: nothing to do: the ids it stops at and the refusal are the same, only named.
- **An open rejection records `person: true` once a person rejects** (with or without a reason, in
  the store's `reports/rejections.json`). A record written before it has no such field and is read
  as before.
  To update: nothing to do: an old record is read as before.
- **An assistant's refusals name the dashboard where no terminal command does it.** "clearing a
  person's rejection", "rejecting an approval", "clearing an accept" and "rejecting an accept" now
  end "needs a person: use the dashboard": no terminal command rejects or clears a rejection, and
  no terminal command accepts one entry's violations alone (`pxsig check --update --only <id>`
  also writes its baseline). "clearing an approval" still names `pxsig approve` too.
  To update: nothing to do: the refusal text only.
- **A re-check keeps a person's approval or accept while its bytes are unchanged and the render
  still passes** (see Security). After an approval, a re-check that passes now leaves the entry
  **Approved**, with its Undo, where it used to read **Pass**: `/__pxsig/status`, `pxsig_list` and
  the dashboard say `approved`, also where the row drifts (it passes while its pixels differ), and
  the Storybook sidebar shows success, as it does for a passing or drifting row. An approval goes
  when the render fails, is flaky (passed on a retry) or errors; an accept goes when the render
  errors or has a violation off its list; a check without accessibility results leaves it. An accept
  a pxsig before this one recorded has no `after` and goes at its next check, as before. An approval
  a pxsig before this one recorded with an accessibility list goes at its next check, as before.
  To update: nothing to do: a re-check that does not keep a decision drops it as before; read a
  drifting entry's drift from the check's counts or `pxsig doctor` while it stays approved.
- **Undoing an approval a re-check kept queues one more check of the entry.** The last check
  compared the render with the approved baseline, which the undo replaced. The re-check needs a
  reachable Storybook; until it runs, the entry's row still shows the result against the approved
  baseline, and until it finishes, approving the entry again answers 409 ("being re-checked"). The
  undo puts back the accepted list from before the approval only while `a11y.json` still holds
  exactly the list the approval wrote: any change since (an accept, an unaccept, a prune) stays, and
  the answer's `notice` says so (a record from an earlier pxsig, without that list, restores as
  before).
  To update: nothing to do; with Storybook down, re-check the entry once it is up, then approve it
  again if needed.
- **A server check waits for the decisions already under way.** A check starts rendering once the
  decisions sent before it have finished (an approval awaiting its capture, the undo that queued
  it), so the render is judged against the baseline they leave.
  To update: nothing to do: a check may start a moment later while a decision is being recorded.
- **An accept's undo recounts its row, and leaves a list changed since.** Undoing an accept restores
  the previous accepted list and now also recounts the entry's new violations in `check.json`
  against it, only while `a11y.json` still holds exactly the list the accept wrote: any change since
  (an unaccept, a prune, an approval) stays, and the answer's `notice` says so (a record from an
  earlier pxsig, without that list, restores as before).
  To update: nothing to do: the row's count matches the restored list at once instead of at the next
  check.
- **An open rejection keeps a person's newest note and newest reason past the newest 20.** A
  rejection keeps 20 reasons, newest first; a person's newest note and newest reason now stay among
  them however many an assistant adds (see Security).
  To update: nothing to do: a rejection with 20 or fewer reasons reads as before.
- **A check without axe results leaves every accessibility decision.** `pxsig check --no-a11y`
  (or a render axe did not run on) checks no accessibility, so it now leaves the entry's
  accessibility decision, an accept or a rejection, as it leaves an entry it did not render; a
  render error still drops it. Before, any check of the entry dropped it.
  To update: nothing to do; to clear an accessibility decision with a check, run one with axe (the
  default).
- **`pxsig check` keeps the decisions on the entries it did not render.** It used to delete
  `review.json` and `a11y-review.json` whole, so `pxsig check --only <id>` (which the MCP's
  `pxsig_check` runs when no server serves the workspace) dropped every entry's decision. Now it
  applies the re-check's rule to the entries it rendered, leaves the others' decisions with their
  carried rows, and drops those of entries gone from the manifest (not with `--suite <name> --out
  check`, whose manifest is not the main one: there it also leaves every open rejection outside the
  suite).
  To update: nothing to do: a full check renders every entry, so only the kept approvals and accepts
  differ.
- **`pxsig check --update --kind environment` writes only what passes, and keeps its review.** It
  used to write renders without comparing them, with `environment` only a label on the log line.
  It now compares first (no retries) and writes only the entries that pass the gate with a
  baseline from a different environment. It keeps, and counts, the passing entries whose
  baseline's environment is the same or differs only in minor fields (such as the pxsig, engine,
  Node, Playwright or axe version, the browser version past its major number, the OS release or
  the container image). It names each other entry with why (`not re-taken: <id>: fails the gate`,
  `new: no baseline to re-take`, `did not render or could not be compared`, `its masks changed`,
  `its masks are blocked`) and exits 1 when it refused any (2 when a render or a write failed). The comparison is
  logged in `reports/history.ndjson` like any check's. Each line it writes carries `passed: true`:
  a baseline it writes over a reviewed one keeps that review, so `pxsig doctor` no longer counts it
  under `unreviewed-new`; one written over an unreviewed baseline stays unreviewed
  ([integrity.md](docs/integrity.md#unreviewed-baselines)). `--allow-masks` has no effect with
  it. `--update` without `--kind environment` is unchanged.
  To update: approve the changed entries in the dashboard first; the re-take then writes the ones
  that pass. An entry it names as not re-taken needs a decision in the dashboard. Baselines
  re-taken before 0.7.8 stay unreviewed (their lines cannot show they passed): review them from the
  "Unreviewed" tile in the dashboard's Coverage view.
- **check.json records the gate for Help.** `check.json`'s `manifest` records `detail: false` when
  the project's `detail` is `false` (absent otherwise). A server check of every entry
  (`pxsig check --full` with no narrowing flag or `pxsig check --all` handed to the server, the MCP
  `pxsig_check` with `all`, or any server re-check that covers every entry) now records
  `manifest.gate` and `manifest.detail` from the project, as `pxsig check` does, keeping the other
  `manifest` keys; a re-check of some entries leaves them ([server.md](docs/server.md)). A
  `check.json` the server creates now also has `manifest`'s `grid`, `modes` and `defaultMode`.
  Before, the server left `manifest` as it was, or wrote none.
  To update: nothing to do; a reader of `check.json` that ignores unknown keys is unaffected.
- **State names, mode names and actions are checked: a warning for now.** A state name, or the name
  of a mode in an entry id (any mode an entry uses but the default mode, which is never in an id),
  that is not lower-case letters, digits and hyphens makes entry ids that `pxsig_entry`,
  `pxsig_review` and rejection packets refuse, and a state's `action` other than `hover`, `focus`,
  `click`, `rightclick` or `press` captured the state with no interaction, without a word. `pxsig
  manifest` now prints a warning line for each (in `warnings` with `--json`) and still writes the
  manifest, and `pxsig doctor` reports them as the new setup problem `name-invalid` (warn;
  `integrity.severity` overrides it)
  ([configuration.md](docs/configuration.md#story-parameters)). These become an error in 0.8.0
  ([decisions.md](docs/decisions.md#names-in-entry-ids-are-checked-a-warning-first-then-an-error)).
  To update: rename such states and modes, and fix such actions, before 0.8.0. A renamed state, or a
  renamed mode other than the default mode, gives its entries new ids, which arrive NEW for a person
  to approve; the old baselines are left without an entry, and `pxsig doctor` lists them as
  orphaned.
- **`pxsig projects`, `pxsig setup --json` and `pxsig manifest --json` no longer print absolute
  paths.** The `projects` heading and `workspace` in its `--json` (and in `pxsig_projects`) are
  the workspace folder's name; `root` in `setup --json` is the repository relative to the current
  folder (`.` for it), or its folder's name when it is outside; `path` and `source.staticDir` in
  `manifest --json` (and the paths in its heading) are relative to the workspace (the folder's
  name when it is outside it). An absolute path names the user. The MCP recipes `setup` prints
  (its `files[].text`) still hold an absolute path: of `pxsig.mjs` for Windsurf and Cline, and of
  the repository as Codex's `cwd`, as before: the assistant needs it to find the server.
  To update: a script that read an absolute path from these fields resolves it from the workspace
  root, the folder that holds `pxsig.workspace.json` (or, without one, `pxsig.config.json`).
- **The dashboard's record repair opens in Review Stories, and re-checks what it repaired.** While
  `pxsig doctor` reports `baseline-pair-mismatch`, the coverage banner's button on a served page
  now reads "Review records to repair". It opens Review Stories on a new "Records to repair"
  filter: each eligible entry with a check row is a card that opens the inspector (next and
  previous through them), and the counts, "Repair `<n>` records" and Cancel sit above them. Before,
  the list opened inside the banner with the confirm below every entry. The repair writes the
  eligible entries on screen only; a search or a mode that hides some names how many it leaves.
  The repaired entries are then queued for a re-check (writes no baseline), so their verdicts
  follow the new records; the result line ends `re-checking <n> entries`, and the plan is read
  again once the server's data changes ([cli.md](docs/cli.md#record-repairs)).
  To update: a script that clicks "Repair baseline records" clicks "Review records to repair",
  then "Repair `<n>` records"; nothing else to do.
- **Stopping `pxsig serve` finishes a rejection's packet first.** A packet is written after the
  reject's answer; Ctrl+C (or SIGTERM) could exit before it was written, leaving it unwritten until
  the entry's next check. The server now waits for packets still being written, for 3 seconds at
  most, before it releases the store lock and exits; a second Ctrl+C exits at once.
  To update: nothing to do; a stop right after a reject can take up to 3 seconds longer.
- **Storybook's sidebar shows a story with no baseline as new, one blocked by masks as an error, and
  each story as its worst entry.** `GET /__pxsig/status` gave an entry with no baseline yet the
  state `changed`; it now gives `new`, a verdict state the addon already knew (a warning dot). A
  story whose worst entry has no baseline yet is `new`. An entry that is `changed` with masks no
  approval passes (over half the capture together, a mask on the story root covering 95% or more of
  the capture, or a mask failing a mask check) now carries `blocked: true`, and so does its story;
  the addon draws its dot as an error (a `new` entry is not compared, so it is never marked blocked;
  the same masks stop its first baseline from being written when it is approved). A story's status
  is now its worst entry's whatever their order (`error`, then `rejected`, `changed`, `new`,
  `flaky`, `drift`, `approved`, `pass`, `skipped`): `rejected` and `changed` ranked alike and the
  first one listed won, so a rejected entry after a changed one (or one with no baseline) was hidden
  behind a warning dot. The tooltip says `new, no baseline yet` and
  `blocked by masks, no approval passes` ([storybook.md](docs/storybook.md#sidebar-statuses)).
  To update: nothing to do with the addon of the same release. A client of `/__pxsig/status` now
  sees `new` for entries and stories without a baseline (where it read `changed`); `rejected` for a
  story where it read `changed`; `skipped` for a story whose entries a check without the server all
  left out, none with a review decision (where it read `pass`), which the addon draws as Storybook's
  pending mark, a pulsing grey dot, where it drew a green check, with the tooltip
  `pxsig: not checked by the last check`; and `blocked: true` on entries and stories.

### Added

- **`pxsig browser start --platform linux/amd64`, and `capture.browserPlatform`.** Runs the
  container image as that platform (`docker run --platform`), so an arm64 machine (Apple silicon)
  renders with the amd64 browser CI uses, emulated. `linux/amd64` and `linux/arm64` are the only
  values; anything else is a setup error naming them. When Docker refuses to replace a local copy
  of the image for the other platform (exit 125, `cannot overwrite digest`), the error names the
  fix, `docker image rm <image>`. `browser.json` and `pxsig browser status` record the platform;
  without the opt-in, `pxsig browser start` on an arm64 machine notes that the image runs natively
  as arm64. The `env-mismatch` finding in `pxsig doctor` names the opt-in when only the CPU
  architecture differs on the same OS (`os.arch x64→arm64`)
  ([container.md](docs/container.md#architecture)).
  To update: nothing to do; nothing changes unless you pass `--platform` or set
  `capture.browserPlatform`.
- **UI contract 1.12.0: `DialogTitle` and `DialogDescription` take `title`.** The inspector cuts a
  long entry id and its reasons with an ellipsis and passes the whole text as `title`, which the
  contract did not list, so the plain adapter and `examples/custom-ui` dropped it and the cut text
  had no tooltip. Both now forward it ([contract changes](docs/ui/contract-changes.md#1120)).
  An adapter written for 1.11.0 keeps building; to show the tooltip, forward `title` and set
  `"contract": "1.12.0"` in its `conformance.json`.
- **Mark reviewed: clear an unreviewed baseline that passes.** A baseline no person approved
  (written by `pxsig migrate`, `approve verify --adopt`, `check --update`, an assistant or a re-take
  before 0.7.8, changed outside pxsig, or with no log line at all) could be cleared only by
  approving a change, and an entry that passes has none: the inspector disables Approve on it. On
  such an entry the inspector now says it is unreviewed and what wrote it, and shows **Mark
  reviewed** in Approve's place. It needs the dashboard link, like Approve, and logs one line in
  `approvals.ndjson` with `kind: "review"` and `before` = `after`, the baseline's sha256 as the page
  was shown it (`POST /__pxsig/mark-reviewed {id, sha256}`). The server answers 400 without a
  `sha256`, and refuses other bytes, an entry with no baseline, one with another decision, one being
  checked or that does not pass (or passed only on a retry), bytes its last check did not compare
  (each check row now records `baselineSha256`, the sha256 of the baseline file the engine compared:
  a baseline written since, outside pxsig, keeps the old row's pass, so it is re-checked first; a
  row from a check before 0.7.8 has none, so after the upgrade an entry is re-checked once before it
  can be marked), and bytes already reviewed. It writes no baseline. A check keeps the review, as it
  keeps a person's approval, while the baseline holds those bytes and the render passes at the first
  try; until a check drops it the inspector's Undo takes it back, and after that `pxsig approve undo
  <batch>` does (and removes its record from `reports/review.json`). Either logs an undo line that
  voids it and restores nothing. The MCP cannot mark reviewed, clear a review or reject over one
  (403, "rejecting a review needs a person: use the dashboard"). The ledger's `unreviewed` on an
  entry carries the `sha256` it assessed ([integrity.md](docs/integrity.md#unreviewed-baselines),
  [server.md](docs/server.md)).

### Changed

- **The dashboard is compiled with the React Compiler, so it re-renders less.** Every component and
  hook of the dashboard compiles with `babel-plugin-react-compiler` 1.0.0, with no bail-out, and the
  build fails if one ever bails out. Measured at e38fd778 with the dashboard's render tests
  (`test/renders.test.mjs`, `test/renders-large.test.mjs`), with and without the compiler: on the
  shipped (hydrotik) dashboard, opening the inspector renders 492 components instead of 614, moving
  to the next entry 408 instead of 586 (386 instead of 541 on some runs, as image loads vary), and
  the Review section 943 instead of 981; with the plain adapter, typing a search into a list of
  1,000 entries renders 143 instead of 224. The shipped script, `classic/assets/app.js`, grows from
  3,211,821 to 3,470,520 bytes (654,414 to 714,683 with `gzip -9`) with the memoization the compiler
  adds. Screens do not change. `pxsig dashboard build` in a project builds without the compiler, as
  before, and needs no Babel.

### Fixed

- **`approve apply` says "Reason not kept" only while it is so.** It printed the line, and
  `Reason: not kept (reports/ is not git-ignored)`, for every plan without a reason, also once
  `reports/` was git-ignored. Now, while `reports/` is ignored, it prints neither and shows such a
  plan as `Reason: none in the plan (not kept when it was made)`. `approve plan` and `approve apply`
  name a git error, when git could not say whether `reports/` is ignored, instead of "not
  git-ignored".
- **The inspector's A and R keys do only what their buttons allow.** A approved a passing,
  unchanged entry whose Approve button was disabled, writing its latest render over the baseline,
  and R rejected an entry with nothing to decide. Both keys now follow the buttons' rules
  (`inspector/decision-rules.ts`), in accessibility sessions too, and do nothing without the
  dashboard link, where the buttons are disabled.
- **docs/container.md no longer says the image runs as amd64 on Apple silicon.** Docker runs the
  multi-arch tag's arm64 variant there, natively, and its renders can differ slightly from CI's on
  x64; the page now says so, and how to opt in to amd64 for both modes
  ([container.md](docs/container.md#architecture)).
- **The quick check (`pxsig check <story id>`, `pxsig_check`) through the server checks every mode
  of a story id.** It used to queue only the entry whose id is the story id (the default mode); a
  story id now goes to the server as a story, as it does without a server. An entry id of another
  mode still checks that one entry. A name the manifest does not have yet registers its story, and
  through the server every mode of it is checked.
- **Stories the CLI's quick check registers through the server are logged as `cli`.** They were
  logged as `mcp`; `pxsig_check` still logs `mcp`. When the server does not answer where the quick
  check looks and the full check runs it instead, a story registered then is logged as `check`,
  as before.
- **A full check and the tools that trace edited files no longer overwrite the server's run
  manifest.** `pxsig check --full` wrote `reports/.run/manifest.json` with its own flags and
  environment before it took the store lock or handed the run over, so beside the server it replaced
  the file the server's engine reads (for checks, `affected`, React analysis and gate reports), even
  when it then refused; `pxsig_affected` and the tools that trace edited files (`pxsig_check` with
  `changed_files` or `since`, `pxsig_stale`, `pxsig_status`, `pxsig a11y --prune` and `pxsig_a11y`
  with `prune_plan`, and the CLI commands that run them) wrote it without the lock too. While
  another live process holds the lock, they now write it to a temporary folder instead, removed when
  they finish (a check also on a signal); a full check that takes the lock after all writes it to
  `.run/` then and runs on that.
- **`check --update` counts an entry as written only when the engine wrote it.** An entry its run
  manifest lacked was skipped by the engine without a word, yet logged as approved (the step said
  `Wrote 0 baselines` and the run exited 0); such an entry is now named `<id>: not written` and the
  run exits 2.
- **An undo could overwrite a baseline changed since its approval** (see Breaking changes).
- **A decision made during a server check could bring back a record the check dropped.** The
  check's write of `review.json` and `a11y-review.json` now waits for the decisions before it, as
  the decisions do for each other; an approval of another entry awaiting its capture wrote back the
  records it had read.
- **A decision refreshes the integrity ledger.** After Approve, Reject, Mark reviewed, an
  accessibility decision or prune, or an undo, the server now runs the integrity pass (debounced),
  so the dashboard's Unreviewed count and each entry's integrity state follow within a couple of
  seconds. Before, a decision that wrote no baseline left them as they were until the next check or a
  watched file changed: after Mark reviewed the Coverage view's Unreviewed tile kept its count.
- **`pxsig doctor` and `check` no longer re-hash unchanged baselines.** The integrity pair check no longer
  reads and hashes every `.psig` on each run: its cache in the store's `cache/` folder also keeps
  each baseline's size, mtime, ctime and inode with the sha256 its bytes hashed to, and reuses that
  sha256 while all four are unchanged. The engine's answer is still kept by the content's sha256,
  and a file whose stat changed in any way (including a same-size edit that keeps its mtime: the
  ctime still moves) is read and hashed again. On the scale benchmark's store (2,742 baselines)
  the pair check's own time drops from about 15 ms to 6 ms on macOS. The cache's format version
  moves to 2, so the first run after upgrading reads every baseline once.
- **Building the dashboard from a design-system folder without its dependencies installed names
  the fix.** With `PXSIG_DS_SOURCE` set to a folder whose dependencies were never installed, the
  build failed with one Vite error per design-system import (176 on the current design system),
  none of which said to install. The build now checks the folder first and stops with one line:
  the design-system folder (`PXSIG_DS_SOURCE`) has no installed dependencies, run `pnpm install` in
  that folder. Its messages no longer print the folder's path.
- **Help › Gate shows the project's gate.** The whole-image rule fell back to `minCells` 2 and
  `threshold` 32 when the report recorded no gate, which are not pxsig's defaults (`minCells` 3,
  `threshold` 24); the detail channel's values were fixed text, and `maxEdgePct` was never shown.
  The section now shows the project's gate as the last check recorded it (the `PXSIG_*` gate
  variables, the binary's gate flags and a story's own gate can override it for a run or a
  story): SSIM, the share of cells that differ by more than the threshold, `maxEdgePct` when set,
  the cell-count clause (left out when `minCells` is `0`), the detail rule's `minTiles`,
  `blockDelta` and `energyDelta`, and the color rule's clauses (each left out when its `minArea`
  or `minCells` is `0`), each value missing from the report taken from the built-in defaults
  ([configuration.md](docs/configuration.md#gate)). The detail rule reads "Off" when the
  gate's `detail` is `false`, which wins: no detail is then checked at all. Otherwise it reads
  "Off for new baselines" when the project's `detail` is `false`: no detail channel is written
  into new baselines, while baselines that already carry one are still checked.
- **On Windows, reading or creating the store lock's files tries again while another process
  replaces or removes them.** When several pxsig processes raced to take over a stale store lock,
  one of them could stop with `EPERM: operation not permitted, open '…\reports\.lock.claim-…'`:
  Windows can refuse to open a file while another process renames over it or deletes it. Reading
  the lock or a claim, and creating one where a hard link was refused, now try again up to four
  times (50 to 200 ms apart) on EPERM, EBUSY or EACCES; a refusal that lasts is still reported as
  before.
- **A process waiting for a live store lock no longer changes the store on every try.** A `pxsig
  serve` started beside another process that holds a project's store lock tries to take it every 2
  s. Each try created its token file (`reports/.lock-<token>`) and a temporary lock file
  (`reports/.lock.<pid>.<hex>.new`) before it found the lock held, then deleted both, so the store's
  `reports/` folder briefly changed every 2 s while that server was read-only. A command refused by
  a live lock did the same once. pxsig now reads and judges the lock first and gives up while the
  lock is live, before it creates any file; a stale lock, or a quiet one a person takes over, is
  still taken over as before.
- **An unknown `--project` and `setup`'s "not installed" note name no absolute path.** The error
  names the workspace file relative to the current folder, or by its file name when that would
  need `../`; with no workspace file, it names the workspace folder's name. The note names the
  repository's `node_modules` relative to the current folder, or by its folder's name.
- **A held store lock names its holder with no absolute path.** The lock recorded the command line
  as run (`/…/node_modules/pxsig/pxsig.mjs manifest`), and the "… holds the store" message printed
  it whole. A lock now records the command's name (`pxsig manifest`, `pxsig check --update`, `pxsig
  serve`), without its arguments, and one written by an earlier version that holds a path is named
  by its holder instead. The message names a store outside the workspace by its folder's name, and
  another machine's lock as "on another machine", without its host name.
- **"Reason not kept" and `reports-not-ignored` name a store outside the workspace by its
  folder's name.** They gave its path relative to the workspace (`../../…`), which can name the
  user, and the server sends the line in its answer to a reject.
- **The engine writes each `history.ndjson` line in one write call, and `browser.json` whole.** The
  check's history line was handed to the file in several writes, so a forced stop could leave part
  of a line; it is now one write call, as [platforms.md](docs/platforms.md#stopping-the-server)
  says of every log line. `pxsig browser start` writes `node_modules/.cache/pxsig/browser.json` to a
  temporary file and renames it into place.
- **`pxsig attach` and `pxsig pack` keep record keys a later version adds.** A key this version does
  not know inside a baseline's record, its `config` or its `detail` was dropped when the record was
  written back, and the read-back check did not notice. Such keys are now kept (after the keys this
  version knows), and both commands compare the record they write with the one they read key for
  key, a `"detail": null` counting as no detail, so a dropped key fails the command. `attach` checks
  before it writes, so a failed check leaves the file as it was. Baselines written by earlier
  versions are written back byte for byte, as before ([spec.md](docs/spec.md#writing-rules)).
- **A failed `.psig` write leaves no temporary file.** The engine writes a `.psig` to a temporary
  file beside it (`<name>.tmp<pid>`) and renames it into place, but left that file behind when the
  write or the rename failed. Each write now uses a new temporary name (`<name>.tmp<pid>-<n>`),
  syncs it to disk before the rename, and removes it when the write or the rename fails.
- **The environment warning on pxsig's own screens names a re-take that works.** For a project of
  the dashboard's own screens (`source: dashboard-screens`), the `env-mismatch` setup warning in
  `pxsig doctor` and the dashboard's Overview suggested `pxsig check --full --update --kind
  environment`, which `pxsig check` refuses for such a project. It now names the pxsig
  repository's `pnpm screens:check --update --kind environment` (with `PXSIG_LIVE_BIN`, and
  `--project plain` for the plain store). The warning for a Storybook project is unchanged.
- **A story none of whose entries the last check covered no longer shows as passing.** An entry that
  a `pxsig check` run without the server left out (`--since`, `--changed` or `--only`) is carried
  forward as `skipped`, and keeps its review decision, which wins where there is one; a story every
  one of whose entries was left out read `pass`, a green dot. With no decision on any of them, it
  now reads `skipped`, which the addon shows as a pulsing grey dot (Storybook's pending mark) with
  the tooltip `pxsig: not checked by the last check`; a story with some checked entries reads its
  worst checked entry. A check in the server leaves the other entries' verdicts as they were
  ([storybook.md](docs/storybook.md#sidebar-statuses)).

### Security

- **An assistant could push a person's reason out of an open rejection, then clear it.** A
  rejection keeps 20 reasons; 20 rejects of one entry through the MCP server dropped the person's
  reason from them, after which an MCP unreview cleared the person's rejection. A person's newest
  note and newest reason (a re-reject may carry none) now always stay among the 20 kept, and a
  rejection a person made stays a person's, so the MCP's unreview of it is refused (403).
- **An assistant could replace a person's approval or accept with its rejection, then remove it.**
  The MCP's `reject` replaced the entry's approval record in `review.json` (and `a11y-reject` an
  accept's record in `a11y-review.json`, with the `before` list the accept's undo restores), and its
  unreview then removed that record: the baseline, `a11y.json` and the approval log were untouched,
  but the entry showed as waiting for a decision again and lost its one-click undo. Both rejects are
  now refused, and a re-check (which needs no token: the MCP's `pxsig_check`, a project's Storybook
  page, `pxsig check`) no longer deletes the record first: it keeps a person's approval while the
  entry's baseline still holds the approved bytes (the record's `after`, their sha256) and the new
  render passes against them, and an accept while `a11y.json` holds its list (the record's new
  `after`) and axe found nothing off it. An approval goes when the render fails, is flaky (passed on
  a retry) or errors; an accept goes when the render errors or has a violation off its list; a check
  without accessibility results leaves it. Every other decision on the entries a check renders goes,
  as before; an accessibility decision only where the check has axe results or a render error
  (`--no-a11y` leaves every accessibility decision, a rejection included). Approvals and accepts are
  a person's only, so a re-check never keeps an assistant's decision. A re-check that drops the
  record (for an approval a failing, flaky or erroring render; for an accept a render error or a
  violation off its list) can be caused by the MCP: a check, the MCP's `pxsig_check` included,
  renders `storybook.staticDir` when nothing answers at `storybook.url`, and that build may be
  stale; a story may also render differently between runs. After that the MCP's reject is accepted.
  The baseline, `a11y.json` and the approval log stay; `pxsig approve undo <batch>` restores the old
  baseline (with the server stopped: it takes the store's lock), and an accept's list stays until a
  person changes it (the dashboard's unaccept, `pxsig a11y --prune`).
- **A Storybook page could run writes as the dashboard.** A served project's Storybook origin
  could post any write that is not a decision (repairs, React runs, Measure renders, Cancel), and
  the browser sends the dashboard link's cookie to another port of the same host (the same site),
  so such a page could run them as the dashboard, including the repairs that write baseline files.
  It may now post only a check, and the cookie counts only on a request from the server's own
  origin.
- **A Storybook page could read the reviewers' reasons.** Every route answered a served project's
  Storybook origin with CORS headers, so its page could read `/__pxsig/data`, reasons included,
  and the event stream's `rejection` and `review` events. Only the addon's three routes answer it
  now, and its event stream carries no reasons ([server.md](docs/server.md#guards)).
- **A baseline write's `kind` could change how its review is counted.** `pxsig doctor` reads a
  line with `kind: "record-repair"` as a record repair: not a review, and carrying the review state
  of the bytes it replaced. Through `POST /__pxsig/approve` it made a person's approval read as not
  a review; through `pxsig check --update --kind record-repair`, a bulk write took the state of the
  baseline it replaced, so it could read as reviewed. Both are refused now.
- **A git error no longer lets a reason into a folder git may commit.** A reason given with a
  decision, a rejection's note and a rejection packet are kept only when the store's `reports/` is
  git-ignored. Any answer from `git check-ignore` other than "not ignored" counted as ignored, so
  inside a repository a git error (exit 128: "dubious ownership", a broken index) or git that did
  not start let them be written into `reports/` even when it was not ignored. Now only "ignored"
  (exit 0) keeps them, and so does a store in no git repository (git says so, asked in the C locale
  so its words are the same in any language, and no `.git` file or `.git` folder with a `HEAD` is
  above the store), as before; any other answer keeps none. The "not kept" line and the
  `reports-not-ignored` warning in `pxsig doctor` then say git could not tell, and why
  ([decisions.md](docs/decisions.md#reasons-stay-on-the-machine)).
- **The engine builds with serde_json 1.0.157.** serde_json 1.0.154 carries two advisories:
  [RUSTSEC-2026-0649](https://rustsec.org/advisories/RUSTSEC-2026-0649) (deserializing a
  `RawValue` from a `Map` skips JSON validation) and
  [RUSTSEC-2026-0650](https://rustsec.org/advisories/RUSTSEC-2026-0650) (parsing a `Value` from
  input that uses the `RawValue` marker key can overflow the stack); 1.0.157 fixes both. Neither
  reached pxsig's engine: both code paths exist only when serde_json's `raw_value` feature is on
  (the engine enables serde_json's default features and preserve_order, never raw_value), so the
  engine reads that marker key as an ordinary object key. The update clears `cargo deny check`.
  The JSON pxsig writes is unchanged.

### Documentation

- **The README shows the workflow.** Below the two screenshots, an infographic in three lanes.
  Local, the only place a baseline is approved: edit a component, `pxsig check --full`, review
  and approve in the dashboard, commit the baselines. Pull Request / CI: pxsig as a required
  check on the affected stories (`pxsig check --full --since` and `pxsig approve verify`); a pass
  merges, and a change goes back to a person, who approves it locally and pushes the baselines.
  pxsig's Own Release: how pxsig itself is released (`ci.yml`, then `release.yml`). On GitHub the
  image follows the reader's light or dark theme (a `<picture>`). npm shows the packed README with
  its own styles, so the packed README drops the dark-theme `<source>` and keeps the light
  `<img>` only (GitHub keeps both). A `<picture>` source's `srcset="…"` that is one bare URL is
  pinned to the release's tag like an `<img src>`; any other srcset (a descriptor, several URLs,
  padding, an empty value, another spelling) is left as written, and `pack-manifest.mjs --check`
  flags it.
  `scripts/workflow-shot.mjs` draws the infographic on the design system the dashboard uses
  ([docs/product-shots/README.md](docs/product-shots/README.md)).
- **SECURITY.md's capability table names the current files.** The "Network: requests" row lists
  every module that calls `fetch` (`src/check/via-server.mjs` and `src/lib/repair/apply.mjs`, where
  that code now lives), and the "Dynamic import" row adds the React analysis worker
  (`src/lib/react/worker.mjs`, the project's own Babel and React Compiler), Playwright's other
  loaders, the dashboard source's build files and the bin's hand-off to a workspace's own install.

## 0.7.7 - 2026-11-28

*Corrected 2026-12-10:* these notes first said every dashboard component compiled with the React
Compiler (0.7.8 compiles the dashboard, after fixing the components the compiler skipped), and described intermediate states of the badges, stat cards, top-bar count
and plain screens that 0.7.7 did not ship. Those lines now say what 0.7.7 shipped; R4's entry
notes that contracts 1.6.0 and 1.8.0 relaxed it, and two lines no longer call development builds
"0.7.7". Nothing else changed.

The masks and gate release. A mask is treated as an exclusion to review, not a convenience: every
baseline records its masks, `data-volatile` marks only the leaf that shows a varying value and
needs a reason, a mask covers every whole pixel its box touches, content that paints outside its
box fails the entry, masks over half a capture or on the story root fail it outright, and no
approval passes a masks change without `--allow-masks`. The gate sees colour: a ΔE00 rule fails
a recoloured flat area or cell that SSIM and the edges missed, with no false positives in a gate
noise run on Linux, macOS and Windows. Captures draw text in grayscale with unhinted advances and
raster every tile in full, so renders repeat, once baselines are re-rendered in one pass. The
drift alarm flags a passing entry whose image has moved from its baseline, and baselines no
person approved are marked unreviewed. Adapters get UI contract 1.7.0, with responsive rules for
the top bar and a name for More, and `pxsig dashboard check` now fails an adapter that breaks a
region rule, with alignment measured from each screenshot and `pxsig dashboard parity` for source
parity. pxsig's own screens hold parity and alignment at zero on the hydrotik design system.

It also brings baseline integrity: `pxsig doctor` finds records and images from different renders
and `pxsig approve repair-records` (and the dashboard's Repair) fixes the eligible ones, a dashboard
build names its source and is served only by the pxsig that built it, and a font swap counts as an
environment mismatch. The dashboard renders far less, every chart has an
accessible name and a text summary (UI contract 1.9.0), pxsig's own looks become adapter props and
one declared theme layer (1.10.0, 1.11.0), and it takes hydrotik's scoped base styles instead of a
reset of its own. The plain adapter now has its own committed baselines and a gating screens job,
with every screen on whole pixels.

### Upgrading from 0.7.6

- **`approve plan` treats a masks change as its own class.** Review each masks change, then re-plan with `--allow-masks <ids>`.
- **`data-volatile` marks a leaf, with a reason.** Move `data-volatile` onto the element that shows the value, and give it a reason (`data-volatile="relative time"`).
- **Masks over half a capture, or on the story root, fail the entry, and no approval passes it.** Make each such mask smaller (mask the value, not the component), or give the story fixed data instead (`pxsig help volatile`).
- **`check --update` and `pxsig baseline` refuse a masks change without `--allow-masks`.** Review the masks, then add `--allow-masks` (or `--allow-masks <ids>`) to the `check --update` or `pxsig baseline` command.
- **`pxsig dashboard check` fails an adapter that breaks a region rule.** Run `pxsig dashboard check` on your adapter's build. For each finding, change the adapter, not the dashboard: keep the top bar on one line (an overflow menu for the links), draw a toolbar's controls and a table's actions at your small size, drop `text-transform` and any re-casing from headers, headings, links, buttons, badges and labels, and show a tone as the colour of a stat card's value, a badge's text or a status badge's glyph, with neutral borders and washes. Keep `className` on each component's root element. An element that breaks a rule on purpose takes `data-layout-allow="<reason>"`.
- **Captures draw text in grayscale, with unhinted glyph advances, and raster every tile in full.** Baselines shift once, where they show text (on Linux) and at some rounded edges, and every baseline reports `env-mismatch` (`browser.launchArgs`) until it is re-rendered. Re-render them all and approve them in one pull request (with `env.strict` or `--strict-env`, run that check without it). Baselines rendered on macOS change little or not at all; re-render them there too to clear the mismatch. In the same pass, review the entries marked "masks changed: grew" (a mask edge on a fractional pixel now covers that whole pixel, so each grew by at most 1px per edge) and approve them with `--allow-masks`. Nothing to change in stories or config.
- **Color changes in flat areas and cells fail the gate.** Baselines whose colors drifted while the gate passed now show as changed, once. Review each in the dashboard and approve the ones that are intended. To loosen the rule for a project, set `gate.color` in its `pxsig.config.json` (for example `{ "deltaE": 5, "minArea": 128 }`); off or past its limits, `pxsig doctor` reports it (`gate-color-off`).
- **A mask covers every whole pixel its box touches.** Part of the one re-approval under "Captures draw text in grayscale": approve the entries marked "masks changed: grew" with `--allow-masks`.
- **Trim keeps masks.** Entries whose story mask reaches the capture's bottom-right corner change size once: review and approve them.
- **A `data-volatile` element's box must hold all of its content.** Where an entry fails this way, change the element's CSS so its box holds its content (drop a fixed `width`, or allow for the `letter-spacing`, shadow or transform), then check the entry again. No baselines change.
- **UI contract 1.7.0: the top bar's responsive rules, and a name for More.** An adapter written for 1.6.0 keeps building, but check its top bar against "Top bar" in docs/ui/build-adapter.md: `TopNav` must put `className` on the bar's root (with the brand, the `NavList` and the `NavEnd` side by side in it); each link and the More trigger one line at its natural width (`white-space: nowrap`, `flex-shrink: 0`); links measured again on resize, font load and a label or count change; the list `flex: 1 1 0`, never narrower than More and the kept link, clipping; the More menu not cut by that clipping; `NavEnd` after the list, never wrapping. Name the More trigger (and its menu) with `moreLabel`, add a `topBar` object to conformance.json (one key per rule: `root`, `oneLine`, `measure`, `list`, `more`, `keyboard`, `moreLabel`, `end`, each `true` or a note), set `"contract": "1.7.0"`, rebuild, and run `pxsig dashboard check`: fix any `top-bar` finding it lists.
- **Elements marked `data-volatile` are masked, and masks are recorded and reviewed.** On the component that shows a varying value, set `data-volatile` (with a reason, if you like) on the element that shows it, e.g. `<time data-volatile="relative time">`. Adopting it (or `capture.ignore`) gives one "masks changed" entry per affected entry: review and approve them once, in the pull request that adds the attribute. Fixed story data (a fixed clock, fixed ids) stays the better answer where it is possible, since a fixed value is still compared.
- **The Storybook addon starts `pxsig snapshot` through pxsig, and needs pxsig 0.7.7 for it.** Upgrade pxsig and `@pxsig/storybook-addon` together, to 0.7.7 or later; nothing to do when the deployed Storybook does not use the snapshot.
- **`pxsig doctor` reports baselines whose record and image come from different renders.** Run `pxsig doctor`; for the entries it lists, run `pxsig approve repair-records` for the eligible ones and review the rest.
- **UI contract 1.9.0: every dashboard chart has an accessible name and a text summary.** An adapter written for 1.8.0 or earlier keeps building, with its charts unnamed. To adopt 1.9.0, give the chart's one tab stop (on recharts 3, the SVG of its keyboard layer, which recharts names from `aria-label` and `aria-describedby` passed to the chart) the name `label` and the description `summary` as text with the `hidden` attribute (tied by `aria-describedby`), with nothing else in it focusable or unnamed; a chart that is not interactive is no tab stop. Set `"contract": "1.9.0"` in conformance.json and rebuild ([build-adapter.md, "Chart"](docs/ui/build-adapter.md#chart)).
- **A dashboard build names the source it came from.** Run `pxsig dashboard build` once more for a custom dashboard (a project's `dashboard.ui`, or a `PXSIG_DASHBOARD_DIR` build) to record the new fields; nothing to do otherwise.
- **The dashboard build is in `classic/`.** Run `pxsig dashboard build` again after upgrading; a build from an earlier pxsig is not served (as before, on any version change). A tool that reads the build's `assets/app.js` reads `classic/assets/app.js` instead.
- **A dashboard build is served only by the pxsig version that built it.** After upgrading pxsig, run `pxsig dashboard build` again (only for a custom dashboard build or a PXSIG_DASHBOARD_DIR build).
- **UI contract 1.11.0: pxsig's own looks are props, not dashboard classes.** A third-party adapter written for 1.10.0 or earlier keeps building, but draws its design system's defaults for these (the inspector as a centred dialog, the titles in the dialog's own type); to keep pxsig's look, implement `Dialog` `layout` and `flush`, `DialogTitle` `mono`, `DialogDescription` `micro`, `Toolbar` `bar` and `CardDescription` `mono`, then set `"contract": "1.11.0"` in its `conformance.json`.
- **A font swap is an environment mismatch.** Nothing to change; baselines record fonts on their next approval, and until then they compare as unknown and nothing is said.
- **pxsig's dashboard: stat cards show their tone as an edge again, as well as the value.** Nothing required. An adapter that colours only a stat card's value still passes; an edge in the item's tone is now allowed.
- **Nothing to do:** `pxsig dashboard check` measures alignment from each screenshot; `@babel/core` and `babel-plugin-react-compiler` are no longer optional peers of pxsig; UI contract 1.6.0: a badge may show its tone as its design system draws it; A bare `/report/` with several projects opens on the first project; The single-entry `compare` weighs masks as `check` does; `drift` means the render differs from the baseline image; The Storybook addon and the platform packages are ES modules; A detail-only change opens on its detail tiles; Approvals of a masks change say so; A mask paints only the masked element; Text is left out of the text record only where a mask is painted; Every baseline records its masks; A masks change is any change; A blocked entry says what to do, and takes no decision; A refused request leaves the dashboard usable; The engine's result cache names the engine build; `pxsig migrate` packs a record with its image only when they are one render; `pxsig check --since <ref>` and `--changed` compare with the ref when the pxsig server holds the store; `pxsig dashboard check` takes a screen again when one of its page's requests ran out of socket buffers; The dashboard's coverage block counts integrity and setup findings, by severity; A render whose Storybook page did not come up names the requests that failed; Choosing a section in the dashboard's top bar moves focus to the section's heading; `pxsig serve` and the `dashboard check` server send text gzipped; Taking over a stale store lock prints one line on stderr.

### Breaking changes

- **`approve plan` treats a masks change as its own class.** An entry whose masks changed is
  planned as `kind: "masks"` (its pixels' kind kept as `change`), and is blocked unless named in
  `--allow-masks id,id`, whatever its pixels: it is never passed as colour only. A shape change
  under it also needs `--allow-shape`. Masks no approval passes (over 50% of the capture, or on the
  story root) are always blocked, and the server refuses to approve them. The dashboard's Approve
  story leaves such entries out, to be approved on their own.
  To update: review each masks change, then re-plan with `--allow-masks <ids>`.
- **`data-volatile` marks a leaf, with a reason.** The attribute may mark only an element with
  text and inline formatting inside (`span`, `b`, `i`, `em`, `strong`, `code`, `time`, `abbr`,
  `sub`, `sup`, `small`, `mark`, `br`, `wbr`), and its value, the reason, is required. Otherwise the
  element is not painted, and the capture records the problem (`problems` in `<id>.masks.json`):
  the entry fails as `mask on a container: …` or `mask needs a reason: …`, naming the element
  (for a container, also the outermost elements inside it that are not inline formatting, each
  once: `elements inside: div, svg`), and no approval passes it.
  To update: move `data-volatile` onto the element that shows the value, and give it a reason
  (`data-volatile="relative time"`).
- **Masks over half a capture, or on the story root, fail the entry, and no approval passes it.**
  All of an entry's masks together over 50% of the capture, or a mask the capture found on the
  story root that covers 95% of the capture or more (a smaller one is weighed by its share), fail
  the entry with `masks cover 62% of the capture, over 50%` or `a mask covers the story root: …`
  and `masksBlocked` on the row. That depends on the
  render alone, and no baseline is written from such a render (nor from one whose capture reports
  a mask it may not apply as asked, `problems` in the masks record): not by the dashboard's approval,
  `check --update`, `pxsig baseline` or `--allow-masks`. The 25% warning now weighs all of an
  entry's masks together (`masksCoverage`), and so do the dashboard's Large mask badge (its title
  names the masks and their share together), the Open items row and the Review Stories filter
  "Masks over 25% of the capture" (were: one mask over 25%). summary.md has a line for each;
  `check --sarif` reports them as `pxsig/mask-limit` (error), `pxsig/masks-changed` and
  `pxsig/large-mask` (warnings, one per entry instead of one per mask), and its `[check] wrote …`
  line counts them that way: entries over the mask limits, with masks changed and with large
  masks (was: each mask over 25% on its own, the other masks results counted as a11y violations).
  To update: make each such mask smaller (mask the value, not the component), or give the story
  fixed data instead (`pxsig help volatile`).
- **`check --update` and `pxsig baseline` refuse a masks change without `--allow-masks`.** An entry
  whose masks differ from the baseline it replaces is not written and is named with what changed
  (`masks changed (1 added: …)`); `--allow-masks` alone writes every such entry, with ids those, and
  names each one written. The engine's `baseline --json` answers `failedIds` and `masksChanged`.
  `check --update` no longer logs an approval for an entry it did not write.
  To update: review the masks, then add `--allow-masks` (or `--allow-masks <ids>`) to the
  `check --update` or `pxsig baseline` command.

### Behaviour changes

- **`pxsig dashboard check` fails an adapter that breaks a region rule.** Every screen is now
  measured against the region rules of the UI contract (docs/ui/build-adapter.md, "Region rules"),
  and each finding names the element that breaks one: `one-line` (the top bar, a toolbar or a row
  of actions takes more than one line), `size` (controls on one line differ in height, or a
  table's actions are taller than the page's small size), `casing` (a header, heading, link,
  button, badge or label drawn in another case than pxsig's copy) and `tone` (a stat card, badge
  or status badge showing its tone as a border, edge, wash or shadow). Unlike axe and layout
  findings, any one exits 1 without `--strict`. They are in `report.json` (`fidelity` per screen,
  `summary.withFidelity`), `summary.md` ("Region rules"), the gallery and the command's output.
  To find the regions in any adapter, the dashboard adds `pxsig-ui-TopNav`, `pxsig-ui-StatGroup`,
  `pxsig-ui-Badge` and `pxsig-ui-StatusBadge` to those components' `className`.
  To update: run `pxsig dashboard check` on your adapter's build. For each finding, change the
  adapter, not the dashboard: keep the top bar on one line (an overflow menu for the links), draw
  a toolbar's controls and a table's actions at your small size, drop `text-transform` and any
  re-casing from headers, headings, links, buttons, badges and labels, and show a tone as the
  colour of a stat card's value, a badge's text or a status badge's glyph, with neutral borders
  and washes. Keep `className` on each component's root element. An element that breaks a rule
  on purpose takes `data-layout-allow="<reason>"`.
- **`pxsig dashboard check` measures alignment from each screenshot.** Two rules, listed apart from
  the layout findings (`alignment` per screen in `report.json`, `summary.withAlignment`, an
  "Alignment" section in `summary.md`, the gallery): `aligned`, a dot or icon is centred on its
  label's capitals within 0.5px (beyond the measure's 0.1px precision), read from the pixels the
  browser drew; and `whole-pixel`, a small
  component that draws an edge has its top and bottom on whole device pixels. Each finding names
  its cause (centred in an odd space, a fractional margin, padding or transform, an earlier sibling
  of fractional height, or a graphic centred on its line box). Like layout findings they are
  advisory; `--strict` exits 1 on any. `data-layout-allow="aligned, whole-pixel: <reason>"` opts an
  element out of the rules it names only, and a half pixel caused by an opted-out element is not
  reported on what follows it.
  To update: nothing to do unless you run `pxsig dashboard check --strict`; then fix each finding
  in the adapter or its design system (even spaces around centred components, whole-pixel line
  heights, a dot centred on the capitals), or opt the element out with its reason.
- **`@babel/core` and `babel-plugin-react-compiler` are no longer optional peers of pxsig.** pxsig
  never used its own copy: the React Compiler analysis resolves both from the project, as before,
  and `pxsig doctor`, `check` and Diagnostics › React report them missing with the same messages.
  Package managers and supply-chain scanners no longer list them, or their dependencies, with
  pxsig.
  To update: nothing to do for a project that has them. A project that wants the Babel compiler
  analysis installs both itself, as before: `npm install -D babel-plugin-react-compiler @babel/core`.
- **UI contract 1.6.0: a badge may show its tone as its design system draws it.** Region rule R4
  now allows either, for `Badge` only: a tone colours the badge's text, or its wash, border and
  dot, in that tone's own colour. `pxsig dashboard check`'s `tone` rule lets a badge pass whose
  wash, border, background or shadow is in the tone it was given, still fails one drawn in another
  tone's colour, and now also fails a badge whose text is under WCAG AA (4.5:1) on its background.
  To know a badge's tone in any adapter, the dashboard adds `pxsig-ui-tone-<tone>` to its
  `className`. Stat cards, status badges and top-bar counts keep R4 as it was. The plain adapter
  is unchanged (the tone colours the text).
  To update: nothing to do for an adapter that keeps the tone in the badge's text. An adapter that
  wants its design system's tinted badges may now use them: keep `className` on the badge's root,
  use the tone's own colour for the wash, border and dot, keep the text at 4.5:1 on the wash, and
  set `"contract": "1.6.0"` in its conformance.json. Run `pxsig dashboard check` on its build.
- **A bare `/report/` with several projects opens on the first project.** With more than one
  project and none named in the URL, the dashboard showed only a load error ("name a project")
  and no project picker. It now opens on the first project in `pxsig.workspace.json`'s
  `projects`, shows the picker, and names the project in the URL (`?project=<name>`), so a reload
  or a shared link keeps it. The server is unchanged: an API request with no project in a
  multi-project workspace is still refused, and every write still names its project.
  To update: nothing to do. To open on another project, list it first in `projects`, or link
  `?project=<name>`.
- **Captures draw text in grayscale, with unhinted glyph advances, and raster every tile in full.**
  Every Chromium pxsig launches (checks, `pxsig serve`, `pxsig manifest`, `pxsig dashboard check`)
  now runs with `--disable-lcd-text --font-render-hinting=none --disable-partial-raster`. On Linux,
  and so in the container and on most CI runners, text was drawn with LCD subpixel antialiasing
  (coloured fringes) and advances rounded to whole pixels (narrower text than macOS draws), so a
  render did not look like the Storybook story it came from. pxsig's container image now sets the
  same text settings in fontconfig (`rgba=none`, `hintstyle=hintnone`, `antialias=true`,
  `lcdfilter=none`) from its next build, which also covers a browser server started from it.
  Renders also differed between runs at antialiased edges: a change after the first raster (a web
  font swapping in, a canvas drawn, a click or scroll) re-rastered only part of a tile, which
  draws a rounded corner at a fractional position slightly differently, and whether it landed
  before or after the first raster was timing. Each render records the arguments in its
  environment (`browser.launchArgs`), and the new `capture.launchArgs` adds a project's own after
  pxsig's, so a later value of the same switch wins (docs/configuration.md, "Text rendering").
  To update: baselines shift once, where they show text (on Linux) and at some rounded edges, and
  every baseline reports `env-mismatch` (`browser.launchArgs`) until it is re-rendered. Re-render
  them all and approve them in one pull request (with `env.strict` or `--strict-env`, run that
  check without it). Baselines rendered on macOS change little or not at all; re-render them there
  too to clear the mismatch. In the same pass, review the entries marked "masks changed: grew"
  (a mask edge on a fractional pixel now covers that whole pixel, so each grew by at most 1px
  per edge) and approve them with `--allow-masks`. Nothing to change in stories or config.
- **The single-entry `compare` weighs masks as `check` does.** `pxsig compare` and the `compare`
  method of the long-lived engine (`pxsig serve`'s stdio protocol) read the render's masks record
  beside the PNG and compare it with the baseline's header `masks`: a mask added, removed or grown
  fails the comparison with the reason `masks changed: …` and the same `masks`, `masksLarge`,
  `masksChanged` and `masksBaseline` fields as a check row, so a single comparison and `check`
  never disagree. `pxsig compare` exits 1 on a masks change, as on a pixel change. A render
  without a masks record compares as before.
  To update: nothing to do; a script that calls `pxsig compare` on a render with masks now sees
  the masks change that `pxsig check` already reports.
- **`drift` means the render differs from the baseline image.** An entry was `drift` when it
  passed with SSIM below 1, which a change too small for the signature's grid never reached. Each
  compared row now carries `differs` (on a passing row: whether any pixel of the render is not the
  baseline image's; `null` when a rule failed it or the baseline holds no image), and `drift` is a
  passing row with `differs: true`: in `pxsig list drift`, the ledger's `drift` code, the
  Storybook addon and the dashboard's Stories filter, now "Passing, but differs from the
  baseline" instead of "Any pixel drift (SSIM < 1)" (which also listed changed entries). A row
  without `differs` (written by an engine before 0.7.7) still drifts when its SSIM is below 1. The
  content cache's key changed, so the first check after the upgrade compares every entry again.
  To update: nothing to do; verdicts and exit codes are unchanged, and more entries can show as
  drift than before.
- **The Storybook addon and the platform packages are ES modules.** `@pxsig/storybook-addon` and
  every `@pxsig/cli-<platform>-<arch>` package now set `"type": "module"`, so registry scanners
  (Socket) no longer mark them "not ESM". The addon's preset is `preset.mjs`, with named exports;
  Storybook 10 imports it as before, under the same names (`@pxsig/storybook-addon` and
  `@pxsig/storybook-addon/preset`), and `require()` of it works on a Node that can require an ES
  module (22.12 or later, which Storybook 10 needs too). A platform package now has `index.js`
  (`export default` the binary's path) and `index.cjs` (the same path for `require`), chosen by an
  `exports` map; `bin/<exe>` and `package.json` stay resolvable by name, so pxsig finds its engine as
  before. Each platform package's self-test also checks that `import`, `require` and the `bin/`
  path give the same file, and pxsig's installed self-test resolves this host's engine package the
  way pxsig does.
  To update: nothing to do for `.storybook/main`, `import`/`require` of the package names, or a
  tool that resolves `@pxsig/cli-<platform>-<arch>/bin/<exe>`. A tool that loaded a platform
  package's `index.js` by its path imports or requires the package name instead.
- **Color changes in flat areas and cells fail the gate.** SSIM, the edge map and the detail
  channel read luminance only, and the cell rule needs a cell's mean RGB to move by more than
  `threshold` (24), so a small area changing hue at about the same lightness passed: a grey badge
  turning to a green wash (CIEDE2000 7.8), a status color on text, a lost row highlight. The new
  color rule runs after the other rules, on the entries they pass, and fails an entry when flat
  pixels (3×3 luminance range under 8 in both images) change by ΔE00 3 or more over 64 connected
  pixels, or when 3 or more grid cells change their mean color by ΔE00 5 or more. A render of
  another size than its baseline (a trimmed component one pixel wider) is compared over the region
  both cover, from the top-left, with the flat-area check alone. Its reasons read
  `color ΔE00 7.8 over 532 px (flat area) >= 3` and `color cells 4 >= 3 (ΔE00 >= 5)`, and each
  row carries its measurements as `color`. The flat-area check uses the baseline image in the
  `.psig`; it adds about 2 ms to a changed 900×600 entry (and up to 4 ms when every pixel drifts by
  one step), and well under 1 ms when the render's file is the baseline image. `gate.color`
  loosens it per project, workspace or story (`deltaE`, `minArea`, `cellDeltaE`, `minCells`;
  docs/configuration.md, "gate.color"); `false` turns it off. An entry checked with it off, or
  past its limits, is the new `gate-color-off` warning in `pxsig doctor` and the dashboard's
  Coverage view; `integrity.severity` can raise it to error but not lower it. A verdict from an
  engine older than the rule (a stale `PXSIG_BIN`) is refused, never recorded as a pass.
  To update: baselines whose colors drifted while the gate passed now show as changed, once.
  Review each in the dashboard and approve the ones that are intended. To loosen the rule for a
  project, set `gate.color` in its `pxsig.config.json` (for example
  `{ "deltaE": 5, "minArea": 128 }`); off or past its limits, `pxsig doctor` reports it
  (`gate-color-off`).
- **A detail-only change opens on its detail tiles.** When the detail channel alone failed an entry
  (every reason is `detail …`) and no pixel differs by more than the inspector's tolerance, the
  inspector no longer opens on an empty pixel analysis ("No changes", "No pixel differs by more
  than 16."). It draws the detail tiles whatever the saved Detail tiles switch says, steps through
  them with N, ⇧N and the change arrows as it does through pixel regions, lands on the first one,
  and Pixel Changes says why: "8 detail tiles changed below the pixel tolerance of 16.", listing
  each tile. The Detail tiles switch still hides them for that entry without changing the saved
  setting. A tolerance low enough for pixels to count as changed, a signature-gate failure and
  every other entry keep the pixel analysis, as before.
  To update: nothing to do; the change is in what the dashboard shows.
- **A mask covers every whole pixel its box touches.** A box with a fractional edge (common with
  unhinted text and `letter-spacing`) was recorded with its edges rounded, and painted on the same
  rounded pixels, so the pixel its edge only partly covered was neither painted nor flagged as
  content outside the box: up to half a pixel of the masked value was compared, and a check could
  pass or fail by which value rendered. Now the record, the paint and the overflow check use one
  definition: on the captured image's pixel grid, the left and top edges are floored and the right
  and bottom edges ceiled, then clipped to the capture. An element painted over everything gets a
  box of pxsig's own at those pixels too. The grid is the image's own: an element screenshot
  starts at the whole pixel left of and above the element, not at its fractional position. A mask
  never covers a pixel its box does not touch, and is never widened to cover content outside it.
  The record keeps whole CSS pixels; a mask with whole-pixel edges is unchanged.
  To update: part of the one re-approval under "Captures draw text in grayscale": approve the
  entries marked "masks changed: grew" with `--allow-masks`.
- **Approvals of a masks change say so.** Every approval of an entry whose masks changed (the
  dashboard, `approve apply`, `check --update`) is logged with `kind: "masks"` and `masks`: what
  changed, `{ added, removed, grew, moved, count }`, selectors only.
  To update: nothing to do; tools that read `approvals.ndjson` can count masks approvals by `kind`.
- **A mask paints only the masked element.** Its box is painted at the element's own place in the
  page, so an open popover or tooltip above a masked element is captured and compared instead of
  painted over. Where that cannot be exact (an image or form control, a faded or filtered parent, a
  static element with offsets or absolutely positioned children), it is painted over everything,
  as before. Only the elements measured just before the screenshot are painted: an element a mask
  matches only at the screenshot, or a mask on more than 500 elements, is a problem
  (`mask not measured: …`) instead of a mask that was never weighed. A mask on the story root (the
  root, or an element that is all of its content) is recorded as `root`; it fails the entry when it
  also covers 95% of the capture or more, and a smaller one is weighed by its share.
  To update: nothing to do; entries with a popover over a masked element read as changed once
  (the popover is now in the capture): review and approve them.
- **Text is left out of the text record only where a mask is painted.** An element a mask selector
  matches but does not paint (nothing of it in the frame, a container `data-volatile`) keeps its
  text in the record.
  To update: nothing to do.
- **Every baseline records its masks.** A `.psig` written from a render with no masks has
  `masks: { "v": 1, "masks": [] }` in its header, so a mask added later is always "masks changed".
  Every writer records them, `pxsig capture` included; a `.pxsig.json` baseline cannot, so writing
  one from a render with masks is refused. Each mask also keeps its `count`, its boxes (`rects`)
  and its pixels (`px`), and the header the masks' share together (`coverage`). Against a baseline
  written by 0.7.6 or earlier (no `masks`), a story's `ignore` is left out only where the
  baseline image shows it painted; anywhere else it is "masks changed: added".
  To update: nothing to do for most stores. Entries whose story masks a 0.7.6 baseline does not
  show painted read "masks changed" once: review and approve them.
- **A masks change is any change.** "masks changed" now also covers a mask that grew by any pixel
  (was: over 0.1% of the capture), one whose boxes moved by more than a pixel (`moved`), and one
  that matches another number of elements (`count`); `masksChanged` gains `moved` and `count`.
  The dashboard's Masks section names them (Moved, Count changed) and says when no approval passes
  the entry.
  To update: nothing to do; an entry that reads "masks changed" for one of these is approved once.
- **Trim keeps masks.** The mask colour (`#FF00FF`) is content when a render is trimmed, so a mask
  in the bottom-right corner is no longer cropped away, and a component that grows under it
  changes the trimmed size. A mask over the whole capture no longer trims it to 16 × 16.
  To update: entries whose story mask reaches the capture's bottom-right corner change size once:
  review and approve them.
- **A blocked entry says what to do, and takes no decision.** Every refusal and every line about
  masks no approval passes names the fix for its cause: `make the masks smaller` (over 50%),
  `mask the value, not the story root`, `give data-volatile a reason, e.g.
  data-volatile="relative time"`, `put data-volatile on the element that shows the value (a
  leaf)` (was: `reduce the masks` or `until the masks are smaller` for every cause), in the
  engine's refusal, `[check] mask:`, SARIF and the tools. The server refuses approve, reject and
  the a11y decisions on such an entry (409, `the masks block this entry, and the author fixes it
  (no decision is needed): …`), and `pxsig approve plan` leaves it out with the same words. In the
  dashboard it is Blocked: out of the review (not in "to review", a session's progress or its
  arrows, nor the a11y queue), with no Reject or Approve in the inspector (the line is in their
  place; the A and R keys send nothing; Re-check stays), in Overview's "Blocked by masks, the
  author fixes them" item and the Review Stories filter "Blocked by masks". It still fails the
  check, CI and doctor. The Masks section shows the line also when no mask was painted (a
  `data-volatile` with no reason or on a container).
  To update: nothing to do; a rejection recorded before on such an entry stays in the log.
- **A refused request leaves the dashboard usable.** A refused decision or re-check in the
  inspector is said under its header; a card's re-check, and the React analysis' Skip, Cancel,
  Measure and Analyse, say it beside their button. None is a browser alert any more, which held
  the page with the button reading "Approving…" until it was closed.
  To update: nothing to do.
- **The engine's result cache names the engine build.** A cached verdict is reused only by the
  build that wrote it (the hash of its executable), so two builds of one version, a pull
  request's and main's, never reuse each other's verdicts.
  To update: nothing to do; the first check after an upgrade runs uncached.
- **A `data-volatile` element's box must hold all of its content.** A mask paints its element's
  box, never more, so anything the value paints outside the box is compared: the check passed or
  failed by which value rendered. Found in pxsig's own examples on Linux: a fixed `width: 4ch`
  under `letter-spacing: 1px` let the last digit paint 3px past the box. The capture now checks the
  pixels after its screenshot, which it leaves as it was: it renders the frame with each
  `data-volatile` element's content hidden, then shown again, and counts any pixel outside the
  painted boxes that differs.
  Such an element is a problem (`overflow` in `<id>.masks.json`): the entry fails as
  `mask content outside its box: <element>: <n> px outside, up to <d> px past its box`, and no
  approval passes it (the fix: let the data-volatile element's box hold all of its content). The
  mask is never widened: what is painted, recorded and compared is still the element's box.
  Selector masks (`ignore`, `capture.ignore`) are not checked. Their elements may be containers
  whose overflow is not the value.
  To update: where an entry fails this way, change the element's CSS so its box holds its content
  (drop a fixed `width`, or allow for the `letter-spacing`, shadow or transform), then check the
  entry again. No baselines change.
- **UI contract 1.7.0: the top bar's responsive rules, and a name for More.** The dashboard now
  decides what its top bar shows by measuring the bar, not by fixed container-query widths: as it
  narrows, the last check goes first, then the modes tag, then the review status beside the review
  button; then the workspace label is capped at 24ch (always below 1024px); then the section links
  move into More (Help kept); then the label truncates; then the end controls go compact (the
  project picker narrows, the review button takes a short label, the connection and the status
  become their glyphs). Widening reverses it, and a wider bar never shows fewer links or controls.
  The last check now shows whenever every link fits beside it, and while it is hidden the
  connection badge's hint and accessible name carry it. The bar is one line from 1440 down to 390
  CSS px with no sideways scroll, and every section is reachable down to 640px. `NavList` takes a
  new optional prop, `moreLabel`: the More trigger's accessible name from pxsig's copy ("More
  sections"). `pxsig dashboard check` sweeps the bar over widths with a new rule, `top-bar`, which
  fails the check on a label taking two lines, Help or More clipped or covered, a section missing
  from both the bar and More, More out of order, fewer links on a wider bar, or a sideways scroll;
  `pnpm screens:check` fails on it too. `pxsig dashboard gaps` reports an adapter's `topBar`
  declaration. The plain adapter (and examples/custom-ui) draws its More menu in a portal into
  the bar's `<nav>` (a landmark), named by `moreLabel`, with its items at the small control size,
  and closes it on Escape from the trigger too. The hydrotik adapter (the bundled dashboard) now names More from pxsig's copy too:
  it passes `moreLabel` to the design system's `NavItems`, so its trigger and menu are "More
  sections" (they were "More navigation"), and its `topBar` declaration meets every rule. The
  `one-line` region rule no longer counts an open More menu that an adapter draws inside the bar
  (a portal into the nav) as part of the bar's line, and the `overlap` layout rule no longer
  reports the page's controls under an open menu (its own items still may not overlap).
  To update: an adapter written for 1.6.0 keeps building, but check its top bar against "Top bar"
  in docs/ui/build-adapter.md: `TopNav` must put `className` on the bar's root (with the brand, the
  `NavList` and the `NavEnd` side by side in it); each link and the More trigger one line at its
  natural width (`white-space: nowrap`, `flex-shrink: 0`); links measured again on resize, font
  load and a label or count change; the list `flex: 1 1 0`, never narrower than More and the kept
  link, clipping; the More menu not cut by that clipping; `NavEnd` after the list, never wrapping.
  Name the More trigger (and its menu) with `moreLabel`, add a `topBar` object to conformance.json
  (one key per rule: `root`, `oneLine`, `measure`, `list`, `more`, `keyboard`, `moreLabel`, `end`,
  each `true` or a note), set `"contract": "1.7.0"`, rebuild, and run `pxsig dashboard check`: fix
  any `top-bar` finding it lists.
- **Elements marked `data-volatile` are masked, and masks are recorded and reviewed.** Content that
  varies from run to run (a time, "3 minutes ago", a commit hash, a build number) no longer fails a
  check when the element that shows it carries `data-volatile`: the inside of its box is painted
  over in every capture, in every project, with no configuration, while a change to the box's size
  or position still shows. The attribute's value is the reason (`data-volatile="relative time"`).
  Each render records the masks that applied (`<id>.masks.json`: selector, source, reason, masked
  pixels; no paths), and a baseline approved from it keeps them in its `.psig` header (`masks`).
  A mask added, removed or grown fails the entry with the reason `masks changed: …`, for a person
  to approve; nothing is approved automatically. Text under a mask is left out of the text record,
  and the a11y pass still runs on it. A project with no `data-volatile` element and no
  `capture.ignore` renders and checks exactly as before; masks from a story's `ignore` against a
  baseline approved before this version are not a change.
  To update: on the component that shows a varying value, set `data-volatile` (with a reason, if
  you like) on the element that shows it, e.g. `<time data-volatile="relative time">`. Adopting it
  (or `capture.ignore`) gives one "masks changed" entry per affected entry: review and approve them
  once, in the pull request that adds the attribute. Fixed story data (a fixed clock, fixed ids)
  stays the better answer where it is possible, since a fixed value is still compared.
- **The Storybook addon starts `pxsig snapshot` through pxsig, and needs pxsig 0.7.7 for it.** The
  addon no longer imports Node's process module: on `storybook build` it loads the workspace
  pxsig's new `pxsig/spawn` export and starts `node … pxsig.mjs snapshot` through it (the same list
  of programs as pxsig's own starts, never a shell, the same 2 minute timeout). With a pxsig older
  than 0.7.7 the build has no snapshot and prints one line,
  `pxsig: no snapshot in this build (the snapshot needs pxsig 0.7.7 or later; this workspace has
  pxsig <version>)`; it starts nothing. SECURITY.md and `docs/platforms.md` say so, and the test
  that holds every start to `spawn.mjs` covers the addon with no exception, and both packages'
  published self-tests (`test/installed/`), which now start node through `pxsig/spawn` too (the
  addon's skips that one check when pxsig is not installed beside it).
  To update: upgrade pxsig and `@pxsig/storybook-addon` together, to 0.7.7 or later; nothing to do
  when the deployed Storybook does not use the snapshot.
- **`pxsig doctor` reports baselines whose record and image come from different renders.** A
  `.psig` holds a record (what the gate reads) and an image (what the inspector shows). `pxsig
  migrate` packed each old record with the old store's image without checking that they were one
  render, so a check could fail an entry while the inspector showed nothing, or pass one whose
  image shows something else. The new setup error `baseline-pair-mismatch` names every such entry
  (`ids`, and `pairs` with each record's and image's sha256; `pxsig doctor` prints the table) and
  the fix. It is an error, so `pxsig doctor` exits 2 while any remain; `integrity.severity` cannot
  lower it. The dashboard's coverage banner shows it. The check reads each image once through the
  engine's new `pxsig pairs` (0.15 s for a 2,754-baseline store).
  To update: run `pxsig doctor`; for the entries it lists, run `pxsig approve repair-records` for
  the eligible ones and review the rest.
- **`pxsig migrate` packs a record with its image only when they are one render.** On a mismatch
  the record is packed alone and its id is listed under "Image left out" (`pairMismatch` in
  `--json`, and in the summary); an engine that cannot check refuses the migration.
  To update: nothing to do for a store already migrated (`pxsig doctor` reports its pairs); a new
  migration lists the records it packed without their image.
- **UI contract 1.9.0: every dashboard chart has an accessible name and a text summary.** `Chart`
  takes two new optional props: `label`, the chart's accessible name (its card's title), and
  `summary`, its data in one line of text from the same data as the chart. A line chart gives each
  series' range ("Changed entries per run, 14 runs: 3 to 12.", the value alone when it is flat), a
  bar chart each bar's value ("Time per compare: CLI process 3 ms, Server request 120 ms."), and a
  chart with no numbers says so ("Engine time per run: no data."). The dashboard passes both to
  every chart (Overview, Runs, Diagnostics), with the words in its copy. In the hydrotik adapter
  (the bundled dashboard) each chart stays one tab stop whose arrow keys move the tooltip, and
  that tab stop is now named by `label` and described by the summary, text with the `hidden` attribute (read once, as the description), so no
  screen moves; it was an unnamed `role="application"`. The fallback table, which the plain
  adapter and examples/custom-ui use, is named by `label` and described by `summary`.
  To update: an adapter written for 1.8.0 or earlier keeps building, with its charts unnamed. To adopt 1.9.0,
  give the chart's one tab stop (on recharts 3, the SVG of its keyboard layer, which recharts
  names from `aria-label` and `aria-describedby` passed to the chart) the name `label` and the
  description `summary` as text with the `hidden` attribute (tied by `aria-describedby`), with nothing else in it focusable or unnamed; a
  chart that is not interactive is no tab stop. Set `"contract": "1.9.0"` in conformance.json and
  rebuild ([build-adapter.md, "Chart"](docs/ui/build-adapter.md#chart)).
- **`pxsig check --since <ref>` and `--changed` compare with the ref when the pxsig server holds
  the store.** The check was handed to the server with only the entries it selected, so the React
  Compiler analysis never ran against the ref: no `[check] react:` lines, no `react` in
  `check.json`, no `react` counts on the history line and an empty `--react-sarif` file. The ref
  (or the files) now goes with the check (`POST /__pxsig/check {since}` or `{changed}`), and the
  server writes `affected`, `react` and the history counts as the check without a server does;
  `pxsig check --since` (quick) and `pxsig_check` read the server's `react` back. The server checks
  a request's ref as the CLI checks `--since` (a commit here, never starting with `-`, no spaces or
  control characters) and its files as paths inside the workspace, and answers 400 with nothing
  queued otherwise. Checks queued with different refs (or files) run one batch per ref, each
  compared with its own. A full re-check in the server without a ref now clears `affected` and `react`,
  as a full check without `--since` writes none.
  To update: nothing to do; the server and the CLI must be the same version, as before.
- **A dashboard build names the source it came from.** The stamp a build writes (`BUILD.json` for
  the reference build, `pxsig-build.json` for `pxsig dashboard build`) records `commit`, the full
  sha of pxsig's own git checkout, `dirty`, whether that checkout had uncommitted changes under
  the paths that feed the build, and `changes`, a sha256 of those changes. A build from an
  installed pxsig, or outside a git checkout, records all three as null: it is the release its
  `pxsig` version names. No path, user name or host is recorded. `pxsig-build.json` also records
  the adapter's name (`adapterName`), and its `adapter` is now the adapter's file relative to the
  project root (a built-in adapter by name), never an absolute path; `pxsig dashboard check` reads
  either form.
  Run from a git checkout of pxsig, `pxsig serve` passes over a `PXSIG_DASHBOARD_DIR` or
  `dashboard.ui` build when the paths that feed the build differ between its commit and the
  checkout's, or its uncommitted changes (by fingerprint) are not the checkout's, with the same
  note as for a build from another version, and says so for a prebuilt dashboard that is out of
  date that way (`pnpm build:dashboard`), which it still serves. `pxsig doctor` reports both as
  `dashboard-stale` ([integrity.md](docs/integrity.md#setup-problems)). A commit that changes
  none of those paths leaves a build current. A build with no commit is compared by version only,
  as before.
  To update: run `pxsig dashboard build` once more for a custom dashboard (a project's `dashboard.ui`, or a `PXSIG_DASHBOARD_DIR` build) to record the new fields; nothing to do otherwise.
- **The dashboard build is in `classic/`.** The prebuilt dashboard in the package and the output of
  `pxsig dashboard build` are one classic script in `classic/` (`classic/index.html`,
  `classic/assets/app.js`), which `pxsig serve` serves and `pxsig report` copies into a static
  report; the folder's top holds only the record (`BUILD.json`, or the `pxsig-build.json` stamp).
  The stamp lists the build's files, and `pxsig serve` serves the prebuilt dashboard, with a note
  naming the command, while a listed file is missing. Adapters are unchanged: no contract change.
  To update: run `pxsig dashboard build` again after upgrading; a build from an earlier pxsig is
  not served (as before, on any version change). A tool that reads the build's `assets/app.js`
  reads `classic/assets/app.js` instead.
- **`pxsig dashboard check` takes a screen again when one of its page's requests ran out of socket
  buffers.** The dashboard asks for its data, whether it can approve and its live connection once,
  after the page loads; on Windows, with several screens loading at once, one of those requests
  could fail with `net::ERR_NO_BUFFER_SPACE`, and the page then never showed that state (the top
  bar's `Can approve`), so the screen failed with `landmark missing`. Such a screen is now taken
  again once, after 500 ms, as a failed page load already was, and gets `"retried":
  "ERR_NO_BUFFER_SPACE"` in `report.json` and a line under "Retried" in `summary.md`. A screen that
  still fails names the requests that failed in its reason, e.g. `landmark missing: text "Can
  approve" (request failed: /__pxsig/status net::ERR_CONNECTION_REFUSED)`; any other error is not
  retried.
  To update: nothing to do; `retried` keeps its one value, and a reason may now end with the
  failed requests.
- **The dashboard's coverage block counts integrity and setup findings, by severity.** Its
  headline read "No errors. 50 components with warnings." while listing setup findings: it counted
  components with changed entries, which are the review queue's. It now counts entries with
  integrity findings and setup findings, errors then warnings ("No errors · 2 warnings",
  "1 error · 1 warning · Never checked: 1"), never changed, new or accessibility entries. The block
  shows for an error, a setup warning or a safe repair to run, and no longer for info findings
  alone (such as older approval-log lines) or for changed entries alone.
  To update: nothing to do; the review queues in the top bar still count the changed entries.
- **A dashboard build is served only by the pxsig version that built it.** `pxsig serve` already
  passed over a project's `dashboard.ui` build from another version; it now does the same for a
  build in `PXSIG_DASHBOARD_DIR` (by its `pxsig-build.json` stamp, or the `BUILD.json` of a
  reference build) and for a build that records no version. It serves the prebuilt dashboard and
  prints one line with the command that rebuilds it. `pxsig doctor` reports such a build as the
  setup problem `dashboard-stale`, with the same command. The reference build's `BUILD.json`
  records the pxsig version (`pxsig`).
  To update: after upgrading pxsig, run `pxsig dashboard build` again (only for a custom dashboard build or a PXSIG_DASHBOARD_DIR build).
- **UI contract 1.11.0: pxsig's own looks are props, not dashboard classes.** The dashboard no
  longer restyles design-system components with its own classes; it asks for the look by prop, and
  the adapter draws it with its design system's variant: `Dialog` `layout="full"` (the full-screen
  inspector) and `flush` (no padding or gap: the inspector, the review summary, the gate report),
  `DialogTitle` `mono` (an id as the title: mono, one line, cut), `DialogDescription` `micro` (one
  line of micro caps), `Toolbar` `bar` (the inspector's toolbar band, items centred) and
  `CardDescription` `mono` (a scenario's change). The reference adapter maps them onto hydrotik's
  opt-in variants, and its top-bar count that asks for action onto hydrotik's subtle attention
  count; the plain adapter and `examples/custom-ui` draw them in their own stylesheet. pxsig's own
  dashboard looks the same as before
  ([contract changes](docs/ui/contract-changes.md#1110)).
  To update: a third-party adapter written for 1.10.0 or earlier keeps building, but draws its
  design system's defaults for these (the inspector as a centred dialog, the titles in the
  dialog's own type); to keep pxsig's look, implement `Dialog` `layout` and `flush`, `DialogTitle`
  `mono`, `DialogDescription` `micro`, `Toolbar` `bar` and `CardDescription` `mono`, then set
  `"contract": "1.11.0"` in its `conformance.json`.
- **A font swap is an environment mismatch.** A Chromium render now records the faces its text was
  drawn in (`<id>.fonts.json`; a baseline keeps them in its `.psig` header as `fonts`). A face is
  named only when the page's own CSS lists it or it is a web font; any other face, the operating
  system's fallback, is kept as a digest and shown as "a system fallback font". When a render drew
  a face its baseline's did not, or not one it did, the row is a `mismatch` with `fonts.used` in
  `envDiff` and the faces in `envFontsUsed`: the `env` line, `summary.md`, `pxsig doctor`, the
  dashboard's coverage banner, `pxsig entry` (an Environment line) and MCP `pxsig_entry`
  (`envFontsUsed`, `envLine`) name them, e.g. `fonts.used: +Arial, −a system fallback font`. The
  row's text is not compared (`textDiff.state` `env-differs`), so a swap is never labelled a copy
  change, and `--strict-env` fails the run after rendering (exit 2). Before, such a render read as
  a pixel change in the same environment. One exception: when the text record shows a copy change
  and the only difference is system fallbacks added (new text in a character the page's fonts
  lack), the row stays a copy change, the `env` line notes `+ a system fallback font for new text`,
  and `--strict-env` does not fail it; a face removed, or a named face added, is still a swap.
  Firefox and WebKit renders record no fonts. `env.ignore:
  ["fonts.used"]` leaves the comparison out.
  To update: nothing to change; baselines record fonts on their next approval, and until then they
  compare as unknown and nothing is said.
- **A render whose Storybook page did not come up names the requests that failed.** A row's error
  such as `storybook-error: the Storybook preview did not start` now ends with the requests the
  page could not load, e.g. `(request failed: /assets/iframe-….js net::ERR_NO_BUFFER_SPACE)`, so a
  module that never loaded is told apart from a preview that was only slow. Nothing else about the
  render or its verdict changes.
  To update: nothing to do; a reader matching the error text should match its start.
- **Choosing a section in the dashboard's top bar moves focus to the section's heading.** A click
  or Enter on a section link, in the bar or its More menu, focuses the section's (visually hidden)
  heading, so a screen reader announces the section and Tab continues in its content. Loading the
  page, a deep link and Back / Forward leave focus where it is.
  To update: nothing to do; keyboard and screen-reader users land in the section they chose.
- **`pxsig serve` and the `dashboard check` server send text gzipped.** The dashboard's script
  (3.1 MB, 650 KB gzipped), its styles and page, and the JSON answers are now sent with
  `Content-Encoding: gzip` when the request's `Accept-Encoding` allows it, with
  `Vary: Accept-Encoding`. A project's store files (`/p/<project>/…`: renders, diffs, baseline
  headers, rejection packets) are sent as before, so the inspector's file sizes stay the files'
  own; so are bodies under 1 KiB, images, fonts and the event stream (`/__pxsig/events`). A file is compressed once per change (kept by path and
  modification time, 32 MiB at most); answers built per request are never kept. Lighthouse's
  desktop run on the dashboard went from a performance score of 0.69–0.82 (LCP 2.9–3.0 s, the
  uncompressed script at its simulated 10 Mbps) to 0.98–0.99. The bundle itself is unchanged and
  still unminified.
  To update: nothing to do; browsers and `fetch` decode gzip themselves. A client that sends
  `Accept-Encoding: gzip` and reads the raw bytes must now decode them.
- **pxsig's dashboard: stat cards show their tone as an edge again, as well as the value.** In the
  bundled dashboard (the hydrotik reference adapter), a stat card in `success`, `warning` or
  `danger` has its design system's 2px accent edge on its start side again, as in 0.7.6, and its
  value keeps the tone's colour. `info` and untoned cards have no edge, as before. UI
  contract 1.8.0 allows it: region rule R4 lets a `StatGroup` item draw a start edge in its tone's
  own colour, its value in the same colour, the label, background and other borders neutral. `pxsig
  dashboard check` passes such an edge and still fails one in another tone's colour, one beside a
  neutral value, or a wash ([build-adapter.md, "Region rules"](docs/ui/build-adapter.md#region-rules)).
  To update: nothing required. An adapter that colours only a stat card's value still passes; an
  edge in the item's tone is now allowed.
- **Taking over a stale store lock prints one line on stderr**: "the store lock was stale (…): taken
  over", naming the pid that held it. It used to happen silently. Standard output is unchanged.
  To update: nothing to do; a script that treats any stderr output as a failure should match on the
  exit code instead.

### Added

- **Check rows carry `masksBaseline`** beside `masksChanged`: the baseline's masks with their
  areas (`[]` when it recorded none), for a reviewer to compare (docs/spec.md, Masks).
- **`pxsig dashboard parity`.** Sets each contract component your adapter pairs with a story of
  your design system beside that story, both rendered in one Chromium with pxsig's capture flags,
  in both themes, and lists what differs element by element: box model, font (and whether the face
  loaded), and the rendered alignment of a dot or icon on its label's capitals. Colour stays with
  the region rules. You supply your design system's built Storybook (`--storybook`, the folder
  holding `iframe.html`), a `parity` list on each component to compare in the adapter's
  `conformance.json` (story id, URL args, the component's props, expected differences with their
  reasons; `parity.storyRoot` and `parity.globals` at the top when your Storybook needs them), and
  the project's Vite to build the comparison page (or `--build`). Each missing piece is named in a
  setup error (exit 2); a difference not listed as expected, or a pair that did not render, exits 1.
  The parity page ships in the package (`dashboard/parity/`). docs/ui/build-adapter.md, "Source
  parity".
- **The drift alarm.** A passing entry keeps its old baseline, so a change the gate does not see
  passed with nothing recording it. Every check now counts the passing entries whose render
  differs from the baseline: check.json's `summary.drift` (`count`, `of`, `share`, `otherEnv`,
  `warnAt`, `warn`), a `[check] drift: 12 of 162 passing entries (7.4%) differ from their
  baseline, within the gate` line, a `Drift:` line in summary.md, one `pxsig/drift` note in
  `--sarif`, a `Drift` row in `pxsig doctor` (`drift` in `--json` and `pxsig_doctor`), and
  "Passing, but differs from the baseline" in the dashboard's Open Items while any entry drifts.
  Entries rendered in a different environment than their baseline are counted apart
  (`otherEnv`). When at least 5 passing entries drift and they are at least 20% of the passing
  entries, `pxsig doctor`, the dashboard's Coverage view, the check's line and summary.md warn
  (`drift-high`); `drift.warnAt` (`{ "count": 5, "share": 0.2 }`, at most 100 and 0.5) tunes it,
  and `integrity.severity` can raise it to error but not lower it. It changes no verdict and no
  exit code ([docs/integrity.md](docs/integrity.md#drift)).
- **Report to pxsig: a gate report for an issue, when the gate got an entry wrong.** A change
  flagged when nothing visible changed, or a visible change that passed, is worth an issue on
  hydrotik/pxsig, and pxsig now prepares it for one entry: the text in the shape of the new issue
  form "The gate got it wrong" (the pxsig version and engine build, the resolved gate with the color
  rule, the metrics, every reason, the changed regions' boxes, the environment class and the mode),
  one PNG with the baseline, the render and the diff side by side, cropped to the changed regions
  (or the full capture), and the link that opens the form with its fields filled. The story id is
  replaced with `entry-1` unless it is kept, and no path, user name or host name is ever in it. An
  image-free report lists each changed region's average colors instead of any image. pxsig opens
  no network connection for it and posts nothing: the person opens the link and posts.
  - The dashboard's inspector has **Report to pxsig** beside Re-check: it re-renders the entry on
    this machine first and says whether it still fails the gate (a dry re-render: the entry's
    render, its result and any review decision stay as they are), then previews exactly what is
    copied, with Full capture, Keep story ID and Image-free, and says the issue is public and
    cannot be fully removed. Copy text, Copy image (one PNG; Save image where the clipboard takes
    no images), Open issue and Cancel; nothing is copied until a copy button is pressed. A page
    without the dashboard link can prepare one too.
  - `pxsig report <id> [--full] [--keep-id] [--no-image]` writes it to the store's
    `reports/gate-report/<id>/` and prints the link. Without an id, `pxsig report` is the static
    dashboard, as before.
  - The MCP tool `pxsig_gate_report` prepares the same report and never posts; its description,
    the MCP instructions and docs/agents.md say an assistant asks the person before anything is
    posted publicly.
  - The server's `GET /__pxsig/gate-report` and `POST /__pxsig/gate-report/self-check`
    (docs/server.md).
  - docs/gate-issues.md: what a report holds and never holds, and how to post one.
- **Issue forms.** hydrotik/pxsig's issues start from a form: Bug, The gate got it wrong (with a
  required checkbox that the images contain nothing confidential), Feature and Documentation.
  Blank issues are off; security problems link to private vulnerability reporting.
- **`pxsig doctor` reports `project-empty`.** A setup warning for a project with no stories (none
  in its story index, none in its manifest), naming the likely cause: a package registered as a
  project that is not one, such as a dashboard adapter. `integrity.severity['project-empty']`
  changes its severity.
- **Unreviewed baselines.** A baseline no person approved (written by `pxsig migrate`,
  `approve verify --adopt`, `check --update`, an assistant, or outside pxsig) is flagged, told from
  `approvals.ndjson`: reviewed means a person's line (the dashboard or the CLI, no assistant
  marker, not an undo) logged exactly the bytes it holds now. The ledger carries `unreviewed` on
  each such entry and `summary.unreviewed` (count, review queue, new, the next ids); `pxsig status`,
  `pxsig doctor` and the MCP `pxsig_status` show them, and the Coverage view has an "Unreviewed"
  tile that lists them in queue order. The queue (baselines written before 0.7.7, or never logged)
  only shrinks; one written without review from 0.7.7 on is named in a `unreviewed-new` setup
  warning. Nothing fails on either. `approvals.reviewOrder` may name a JSON file ordering the
  queue (`first`: components first; `usage`: then the most used).
- **Masks in the dashboard.** The inspector has a Masks section listing each mask on the render:
  its selector, where it came from (`data-volatile`, the story, the project, the workspace), its
  reason and its share of the capture; when the masks changed since the baseline, each is marked
  Added, Removed or Grew with its share in the baseline and in the render. The header and the
  entry's card show Masks changed and Large mask (a mask over 25% of the capture). Overview's Open
  items lists the entries with a large mask while there are any, and Review Stories filters them
  ("Masks over 25% of the capture").
- **A masks-only change is not an empty view.** When the masks alone failed an entry and no pixel
  differs by more than the tolerance, the change stepper reads "Masks changed", Pixel Changes says
  "No pixel differs by more than 16. Only the masks changed.", and the Masks section comes first
  in the side panel with the masks before and after.
- **Help: "Values that vary".** `pxsig help volatile` and the dashboard's Help ("Values That
  Vary"): fixed data first (a fixed clock, fixed ids, a fixed hash), then `data-volatile`,
  `capture.ignore` / `capture.addIgnore`, how masks are recorded and reviewed, the 25% warning
  and the one-time "masks changed" approvals on adoption.
- **`capture.ignore` and `capture.addIgnore` mask selectors in every story.** Set in
  `pxsig.config.json` or under the workspace file's `defaults`. `capture.ignore` replaces the list
  inherited from the workspace, as arrays do; `capture.addIgnore` adds to it. `pxsig config` lists
  each selector with the layer that set it. Both are off by default.
- **A mask over 25% of a capture is a warning.** `pxsig check` prints `[check] mask:` lines,
  summary.md gains a Masks line, and `check --sarif` adds a `pxsig/large-mask` warning per mask
  (`pxsig a11y --sarif` is unchanged). Warning only: it changes no verdict or exit code. Check rows
  carry `masks`, `masksLarge` and, on a change, `masksChanged` (docs/spec.md, section 7).
- **Masks in the MCP tools.** `pxsig_list` (and every answer that lists entries in brief) carries
  `masksChanged` (added, removed, grew: selectors) when the masks differ from the baseline's, and
  `masksLarge` for a mask over 25% of the capture. `pxsig_entry` adds the render's masks in full
  (`masks`: selector, source, reason, share of the capture), the baseline's beside a change
  (`masksBaseline`) and one sentence per large mask (`maskWarnings`) (docs/mcp.md, Masks).
- **`pxsig doctor` lists the masks in force.** A Masks row says that every `[data-volatile]`
  element is masked wherever it renders, how many selectors the config adds and how many baselines
  record masks; a Masks table lists each `capture.ignore` / `capture.addIgnore` selector with the
  layer that set it (workspace defaults or project config), as `pxsig config` does. `--json` and
  `pxsig_doctor` carry it as `masks`. Information only: the exit is unchanged.
- **`pxsig/spawn`.** `spawnSync`, pxsig's guarded program start, as a public export with
  TypeScript types (`docs/package.md`). It starts only the programs pxsig starts, never through a
  shell, and throws for anything else.
- **`pxsig approve repair-records`, and Repair baseline records in the dashboard.** For a baseline
  whose record and image differ, writes the record again from the image already in the baseline,
  only when its latest render is that image pixel for pixel, the render passes the current record
  under every rule except the colour rule, and only `pxsig migrate` ever approved it. It lists the
  eligible entries with why each qualifies and the others with every condition each fails; `--yes`
  (a person at a terminal, from a list printed in the last 24 hours) or the dashboard's confirm
  (the dashboard link; each entry's image is shown first) writes them. It approves no change: the
  image, masks, thresholds and config stay as they are, the entry stays unreviewed (also after
  `pxsig approve undo` of the repair), and the safe
  repairs never run it. Each write is snapshotted (`pxsig approve undo <batch>`) and logged with
  the new kind `record-repair`, with the file's and the record's sha256 before and after;
  `pxsig approve verify` fails such a line whose record does not match its image
  ([docs/cli.md](docs/cli.md#record-repairs)). The engine gains `pxsig pairs` and
  `pxsig rerecord`.
- **The dashboard shows which build it is.** On hover of "pxsig" in the top bar, after the
  versions, and as the last line of Help: the short commit, "modified" and the changes' short
  fingerprint for a build with uncommitted changes, so two modified builds of one commit differ (or "release build" with no commit), the design system's commit, the
  adapter and the build time in UTC; the pxsig version it was built for when it is not the
  server's. `GET /__pxsig/data` carries the same fields as `build`
  ([server.md](docs/server.md)), with no path.
- **The server sends the dashboard's repair plan.** `GET /__pxsig/data` and the `integrity` event
  carry `repair: { entries, steps: [{ action, count }] }`: the steps the dashboard's safe repair
  would run (not blocked, not a person's), recomputed from each ledger.
  `GET /__pxsig/data` also carries `storeHeld`: whether this server holds the store lock (a
  boolean, nothing about the process that holds it).

### Changed

- **The bundled dashboard's badges follow its design system.** The reference adapter draws a
  `success`, `warning` or `danger` badge as the design system's own tinted variant (a wash, a
  border and a dot in the tone's colour, the text in the tone's colour); `emphasis` does not change
  those. `neutral` and `info` badges are drawn as before.
- **The reference dashboard's components take their design system's reset and body type.** The
  prebuilt dashboard draws the design system's components as its own stories draw them: no
  browser padding or margins on their elements, border-box inside them, their buttons and fields
  in the surrounding font, and the body's line height (1.5) on the outermost of them, scoped to
  those components and nothing else of the page. Buttons, links and the copy button's text sit as
  in the design system; most screens move by a few pixels.
- **Assistants are told never to pass an entry by masking it.** The instruction `pxsig setup`
  prints, the MCP server's instructions, the descriptions of `pxsig_check`, `pxsig_list`,
  `pxsig_entry` and `pxsig_rejected`, and a rejection's prompt all say, word for word: "Never add a
  mask, ignore, `data-volatile` or raise a threshold to make an entry pass; flag the entry for a
  person instead." docs/agents.md has a Masks section.
  `pxsig setup` never edits an instruction file that exists: add the two lines by hand
  (`pxsig setup --print` prints the whole instruction).
- **pxsig and the Storybook addon ship a self-test.** Each tarball now holds
  `test/installed/package.test.mjs` (Node built-ins only: no network, browser or engine), as the
  platform packages hold `test/binary.test.js`. In pxsig it checks that `pxsig --version` reports
  the installed version and the shipped UI contract, that every `bin` and `exports` target is in
  the package, and that `pxsig/workspace`, `pxsig/psig`, `pxsig/dashboard` and the UI catalog
  resolve by name; in the addon, that the preset gives Storybook its `managerEntries`,
  `managerHead` and `staticDirs`, that `manager.mjs` parses and every helper it imports is shipped,
  and that the helpers load without Storybook. Run it from a project with
  `node --test "node_modules/pxsig/test/installed/*.test.mjs"` (or the addon's folder). The
  install smoke test now packs and installs the addon too and runs all three self-tests.
- **The bundled dashboard shows a tone as its design system draws it.** pxsig's own dashboard
  (the reference adapter) draws a badge in the design system's tinted variant, a stat card's value
  in the tone's colour with a start edge for `success`, `warning` and `danger`, and the top-bar
  count that asks for action as hydrotik's subtle attention count. Every tone meets WCAG AA as text
  on its background in both themes. `pxsig dashboard check` on it now reports no region-rule
  finding.
- **The plain adapter's top-bar counts take their tone.** A count that asks for action ("Review
  Stories 2") draws its digits in the accent, a plain total in the text colour, as R4 says; the
  plain adapter drew every count the same. The same change is in `examples/custom-ui`.
- **The dashboard sits on whole pixels.** Its own text that other parts stack under now has whole-pixel
  line heights (micro labels 14px, the lede 22px, the inspector's side panel 20px, its text
  changes 18px, the heatmap legend 16px, the review session's progress row and every side-panel
  section 20px), the inspector's signature images are whole pixels tall, the reference adapter
  draws the design system's icons as blocks, as its stylesheet does (a select's chevron sat 3px
  above its label), the top bar's approval badge is no taller than the badge, and the gate
  report's preview is a fixed 7rem tall (scaled to fit; the copy is still the full PNG). Small components on pxsig's own screens no longer land on half pixels, where the
  browser draws their borders and text apart.
- **pxsig's own screens hold source parity and alignment at zero.** The screens workflow fails on
  any alignment finding and any source-parity difference on pxsig's own screens, with no
  exceptions: the design system the reference adapter draws with sits on whole pixels too.
- **The dashboard draws the design system's components as the design system draws them.** The
  reference adapter maps the UI contract's props onto hydrotik's and no longer re-styles them:
  `info` badges use the design system's default (primary) badge and `neutral` badges its secondary
  one; the side panel is hydrotik's `auto` mode (pushed in beside the records, overlaid below the
  layout's `lg` step, 64rem, where it was 60rem), with focus moved into it on open; an alert is a
  non-live region named by its label, whose title is not a heading, its title drawn in the text
  colour as the design system draws it; stat cards draw their own corner arrow, keep their accent
  edge for `success`, `warning` and `danger`, and their widths land on whole pixels. Hover fades
  take the design system's 100ms (`motion.fast`, 120ms before). The top bar's count that asks for
  action is hydrotik's subtle attention count. The design system is pinned at a newer commit.
- **UI contract 1.10.0:** a `StatGroup` item takes `affordance` (`filter` | `link`), for a design
  system whose stat card draws its own corner arrow; the dashboard passes it beside `icon`. An
  adapter written for 1.9.0 or earlier keeps drawing `icon`
  ([contract changes](docs/ui/contract-changes.md#1100)).
- **`pnpm ui:check` holds the reference adapter to prop mapping:** no styles of its own, no
  stylesheet but the design system's, and inline styles for layout glue only. The four
  stylesheets it still needs are listed with what each waits on.
- **`pnpm ui:check` holds every dashboard style to layout glue on design-system elements:** a
  contract component's class or inline style, a global selector on a design-system hook and a
  focus rule other than the shared focus lines are found wherever they are in the dashboard. The
  ones that exist today are listed in `ui-tools/ds-reach-pending.json`, each with what it waits
  on; the list only shrinks.
- **The dashboard renders far less.** Opening, moving in and closing the inspector no longer
  re-render the section behind it; the inspector's parts skip the renders that do not change them;
  the Review list follows its search through a deferred value and keeps the cards still listed.
  On a 48-entry demo project with the reference adapter, the next entry (J) renders 2,454 -> 540
  components, opening the inspector 2,023 -> 613 and closing it 949 -> 2. The dashboard is
  not compiled with the React Compiler in this release (0.7.8 compiles it, after fixing the
  components the compiler skipped). Screens do not change.
- **The dashboard takes hydrotik's own base styles for its components.** The reference adapter
  used a reset of its own for the design system's elements; it now calls the design system's scoped
  base stylesheet (`applyBaseStyles` on its `ds-` classes, without the heading rule, so the
  dashboard's titles keep their type). Inline code in an empty-state message is drawn at the body
  size (16px). The dashboard's own images and text areas inside a component no longer take the
  reset: story-card thumbnails are 1px taller, the inspector's signature images 2px larger, and the
  report text area's lines tighter.
- **`pnpm ui:check` holds pxsig's own looks to one declared theme layer.** The few rules that
  still change a design-system element, or that are exceptions on the dashboard's own markup (the
  story card's focus halo), live in `src/styles/theme-layer.css.ts`, each declared in
  `src/styles/theme-layer.json` with what it changes, why, its decision and the screens that show
  it. The check fails an export without its entry or an entry without its export, and an entry
  whose properties differ from the rule's. A focused story card is now visible in forced-colors
  mode.
- **The decision window's title is set by React 19's `<title>`** instead of an effect that wrote
  `document.title`. The title reads the same ("pxsig: recording a decision").
- **The Help page's reference rows are no longer tab stops.** Each row of a section with a drawing
  took keyboard focus to highlight its place in the drawing, which made the page 89 tab stops long
  for text that is not a control. The rows are now plain text (13 tab stops); pointing at a row
  still highlights the drawing.
- pxsig's own CI: the plain adapter's screens (`Dashboard screens (plain)`) now fail the run as the
  reference screens do, against their first committed baselines, instead of reporting only.
- **The scale benchmark times a packed build of the commit, as users install it** (for
  maintainers). `scripts/bench/run.mjs` packs pxsig the way a release does, installs it with the
  engine as its platform package in a temporary folder, and times that against the last release;
  the git checkout paid for git calls an installed pxsig never makes, about 80 ms in `doctor`.
  `--checkout` times `packages/pxsig` in place, for profiling (docs/benchmark.md).

### Fixed

- **`pxsig dashboard check`: a screen that clicks a control enabled late no longer scrolls only
  sometimes.** Playwright retries a click on a control that is not enabled yet, and its later
  attempts scroll the control into view; in a dialog that clips its overflow, one of them moved the
  whole dialog up, depending on how soon the control was enabled (the inspector's Reject waits for
  the entry's images). A `click` action now waits for its target to be enabled and the layout to
  hold still, then clicks without a retry. Screens rendered as before match their baselines.
- **`pxsig dashboard check`: a screen that clicks, then scrolls, no longer shows a hover only
  sometimes.** The click left the pointer where the scroll brought other content, and the browser
  re-hovers it on a timer of its own, so a row under the pointer was highlighted in some captures
  and not in others. After a `scroll` action that follows a `click`, the pointer moves to the
  page's corner, where nothing hovers. A screen like that shows nothing hovered from now on: its
  baseline changes once, to be approved.
- **`pxsig dashboard check` no longer reports a control scrolled out of the window as overlapping.**
  A control whose centre is outside the window (scrolled under a sticky top bar) is not measured by
  the `overlap` rule, as it is not drawn there.
- **Esc in a dialog over a dialog closes only the top one** in the plain adapter (and the example
  adapter in `examples/custom-ui`): a dialog's cancel no longer closes the dialogs around it.
- **The inspector's header sits on whole pixels.** On the reference adapter its title and
  description took the dialog's line-height ratios at pxsig's sizes (17.5px and 15.75px), so the
  header was 94.25px tall and everything below it, the stage and the side panel, sat on a quarter
  pixel, with the review buttons centred on 41.625px. They are now 18px and 16px: the header is
  95px and the buttons sit on a whole pixel.
- **The Overview's Changed Entries per Run chart is 85px tall, a whole pixel.** It was a third of
  the Runs page's 16rem, 85.33px, which the chart's axes then laid out on a fraction of a pixel.
- **`pxsig dashboard check`'s layout rules skip visually hidden elements.** An element clipped to
  nothing (`clip-path: inset(50%)`, or `clip: rect(0 0 0 0)`) draws none of itself, but its
  overflow counted as clipped content, so a slider's range input (Base UI hides it in the thumb at
  the thumb's size) read as "cuts off its content" once the thumb was narrower than a range input's
  minimum width. Such elements no longer count for any layout rule; one clipped only in part still
  does.
- **A Markdown table cell keeps a backslash before a pipe inside the cell.** Plain (Markdown)
  output escaped a cell's pipes but not its backslashes, so a value such as `a\|b` printed as
  `a\\|b`, where the pipe ended the cell and shifted the row's columns. Backslashes are now escaped
  too, and a Windows line break becomes a space like a Unix one.
- **A mask's share of the capture is measured on the image that is compared.** The masked pixels
  were counted on the capture before trim and divided by the trimmed image, so a mask over the
  whole component (which trim crops down to 16×16) made every mask on that entry read 100% of the
  capture and warn. The capture now also records each mask's boxes, and the area is the part of
  them inside the trimmed image, as a share of that image. Verdicts are unchanged; a baseline
  approved with the earlier area reads no "masks changed", since the new area is never larger.
- **The plain adapter colours every badge tone.** Its `Badge` drew `warning` and `info` in the
  ordinary text colour; each tone now colours the badge's text in that tone's colour (`info`: the
  accent), as region rule R4 says, with the wash, border and fill left neutral (`solid` still draws
  as `subtle`). Each tone colour meets WCAG AA as text on the page, card and badge backgrounds in
  both themes. The same change is in `examples/custom-ui`.
- **The plain adapter's top bar stays on one line.** Its section links wrapped onto a second line
  when the bar was narrow (with several projects at 1280 px, and at 900 px), which breaks region
  rule R1, so `pxsig dashboard check` failed on it. The links that do not fit now move, the last
  first, into a More menu at the end of the bar; Help (`keep`) stays in the bar at every width. The
  menu is a menu button: Enter, Space or the arrow keys open it, the arrow keys, Home and End move
  through it, and Escape closes it and returns focus to the button. Its `TopNav` is now `full` in
  its conformance, and `pxsig dashboard check` passes on it with no known breaks. The same change is
  in `examples/custom-ui`.
- **The bundled dashboard's design-system components have their intended size.** The reference
  adapter loaded its design system's fonts but not its global box-sizing reset, so every one of
  its components was `content-box` and grew by its border and padding: a badge was 22px instead of
  20px, a keyboard key 22px instead of 20px, a slider thumb 20px instead of 16px, a stat card 35px
  wider, and data-grid cells and card edges off by a pixel or two. The adapter now applies that
  reset to the design system's own elements only (the classes its stylesheets define, prefixed
  through the new `classPrefixes` adapter build setting), and leaves the dashboard's own markup as
  it was.
- **An open More menu closes when the window widens and every section fits.** On the reference
  adapter (the bundled dashboard) the menu stayed open with its trigger hidden: an empty box sat at
  the top left of the window, and the menu came back open with its sections when the window
  narrowed again. The design-system pin moves to hydrotik's fix, which also closes a section menu
  that moves into More while open. The plain adapter and `examples/custom-ui` already closed it.
  The top-bar flow test now checks this on every adapter.
- **The Storybook panel fetches the status once per burst of server events.** The server sends
  hello, data, review and integrity together; each one refetched `/__pxsig/status` and cleared and
  refilled the sidebar statuses (5 fetches and 5 status-store writes when the panel connected; now
  1 and 1). An answer that changes nothing no longer re-renders the panel or touches the sidebar.
- **Check story and Check all say when a check did not start.** A server error or no answer used to
  leave the panel unchanged; the panel now shows a line such as "Check not started: the pxsig server
  answered 500."
- **The panel's status line and "Checking…" are live regions,** so a screen reader reads them when
  they change. The panel draws its own background, so its text keeps its contrast in any host, and
  "Open dashboard" opens the dashboard with `noopener`.
- **`pxsig doctor` and every other command start as fast as in 0.7.6 again.** `pxsig doctor`
  reads each baseline once (development builds read it up to four times: for the image check, the
  unreviewed-baseline hash, the text count and the mask count). Every command also loaded the capture
  pipeline, the gate report and pngjs at start-up; they now load when a command uses them. Output
  is unchanged.
- **`pxsig dashboard check` sweeps the top bar's scenarios side by side.** The top-bar sweep (four
  scenarios over 15 widths each) ran one scenario after another and took about 60 s of a check of
  the 156 screens. Each scenario now sweeps on its own page at the same time; the findings and their
  order are the same. The plain example adapter's strict check went from about 115 s to about 58 s.
- **The dashboard no longer logs 404 errors on load.** Its page declares an empty icon, so the
  browser no longer asks the server for a `/favicon.ico` it does not have. `pxsig dashboard
  check`'s sample server now answers the sample entry's diff page as the engine writes one, so the
  inspector's Files section shows its size instead of `missing`.
- **`pxsig dashboard check` shows real signature images.** Its sample server served the sample
  diff for the inspector's baseline and current signatures and cell heatmap, drawn square from a
  wide image. The check now has the engine make them from the sample images once, as a check
  writes them (square), in a temporary folder; without the engine the diff stands in as before.
  The check's inspector screens show the new thumbnails.
- **An old Diagnostics link entered on an open dashboard opens its part.** Changing the address
  from `#react` to `#react-renders` on an open page left React on the Compiler: only a load read
  the part from the link. Every link of a section folded into Diagnostics (`#react`,
  `#react-renders`, `#scenarios`, `#calibration`, `#performance`) now opens the part it names on a
  load and on a change alike; `#scenarios`, `#calibration` and `#performance` used to open
  Diagnostics on its first part.
- **The dashboard's own list controls show a 1px focus outline.** Scenario items and the
  inspector's region buttons drew a half-strength halo as their only focus indicator, 2.7:1
  against the surface in the dark theme and 2.3:1 in the light one, below the 3:1 of WCAG 1.4.11.
  They now draw a 1px outline in the focus colour, which forced-colors mode also paints. The
  reference dashboard's focus colour is the design system's own (`focusColor`, between the border
  colour and the focus ring), as on its components: 3.8:1 dark and 3.3:1 light on a card.
- **The inspector's image stage and its swipe handle show their keyboard focus over the images.**
  The stage's focus ring was an inset shadow the images covered, so focusing it showed nothing, and
  the swipe handle had the browser's default ring. Both now draw two 1px lines above the images, on
  keyboard focus only: one in the text colour and one in the page background inside it. An image can
  hold any colour, and no single line, the focus colour included, keeps 3:1 against all of them; of a
  dark and a light line, one does (at least 3.97:1 in the dark theme and 4.2:1 in the light one,
  over every colour).
- **"Run safe repairs" shows only when the repair would do something.** It showed for any setup
  finding, none of which a safe repair fixes, and a click answered "No issues can be repaired
  automatically." It now shows only when the server's plan has a step, as "Run safe repairs · N
  entries", including for a missing render or a legacy baseline, which never offered it. A register
  step blocked without a running Storybook, and the repairs a person runs at a terminal (a torn
  approval log, pruning orphans), never show it.
  On a read-only page (opened without the dashboard link), the button is hidden and the block
  names the step instead, as the inspector does for approving: the folder, the
  `pxsig serve --link` command to copy, and the link's timing.
  On a server that does not hold the store lock (another pxsig process holds it, and the repair
  would be refused), the button is hidden and the block says so: "Read only: the store is held by
  another pxsig process. Repairs run there."
- **"View components" shows only when entries have findings** (or wait for a first approval); for
  setup findings alone, Coverage had nothing to show about them.
- **Setup findings show a title instead of their code**, for `store-conflict`, `line-endings`,
  `log-torn`, `verify-unlogged`, `reports-not-ignored`, `approvals-identity`,
  `log-legacy-personal`, `path-portability`, `dashboard-stale` and `version-required`.
- **Progress captions sit on whole pixels in the dashboard.** The design-system Progress caption row
  had a ratio line height, so a row with a label and a value was 15.125px and a list of them drifted
  off the pixel grid. It is now a 1rem line: 17px with a value, 16px with a label alone. Captions sit
  about a pixel lower.
- **The React tables give the entry and the file the room.** Every column of Diagnostics › React's
  Renders per Entry and React Compiler tables had the same width (226 and 194 CSS px at 1440), so
  a design system's entry ids (`components-chart--area-chart-stacked@light`) and file paths were
  cut off while the number columns stood half empty. The counts, outcomes, rule, line and top
  component now get a width that fits them, and Renders' Entry column (772 px at 1440) and the
  Compiler's File column (588 px) take the rest, as the Overview's tables do. The File column
  keeps at least about 14 characters (the table scrolls when the room is narrower, as with the
  side panel open at 900 px), cuts a long path at its end, and shows the full path on hover and
  in the side panel.
- **The dashboard's own transitions stop under reduced motion.** With `prefers-reduced-motion:
  reduce`, `--pxsig-motion-fast` is now 0s, so the story card's hover icon and the Help page's
  drawing change at once instead of fading over 120ms. The adapter's components keep their own
  handling.
- **The inspector's Files links keep their external-link icon when the panel is narrow.** A file's
  label too long for the side panel was clipped together with its icon, so the icon was cut off or
  hidden and read off its label's capitals (`dashboard check --strict` reported it with wider
  system fonts, as on macOS). Now only the label is cut short, with an ellipsis and its full text
  as a tooltip.
- **The plain build's top bar, tables, heatmap legend and dialogs sit on whole pixels.** The section
  links (22px lines) and More (18px, a flex item) centre on whole pixels in the bar, and so does the
  More menu under it; the fallback table's header row is a whole pixel tall (separate borders, an
  18px line); the fallback heatmap's legend has a 16px line, so its swatches centre on whole pixels
  and on the capitals; a modal dialog is centred on a whole pixel, not by the browser's auto margins.
  The hydrotik build is unchanged.
- **The plain adapter's badges are 18px tall.** They took the inherited normal line height, 17px
  with their borders, so in the top bar (28px) the modes, the connection and "Can approve" or "Read
  only" sat on half pixels, and a badge beside an 18px icon was 0.5px off. A badge now has a 1rem
  line height of its own. The hydrotik build is unchanged.
- **`pxsig serve` answers a revalidation with 304.** The dashboard's files (its 3 MB script among
  them) are served `no-cache` with a Last-Modified date, but a request that sent the date back was
  answered with the whole file again, so the Storybook panel downloaded the script on every story
  switch. Files now carry a weak ETag, and a request whose If-None-Match or If-Modified-Since
  matches gets 304 with no body and the same headers.
- **A store lock left by a killed process is taken over on Windows too.** A pxsig process stopped
  outright (Task Manager, a closed terminal, `kill -9`) leaves its store lock behind. The next
  command judged it by its process id, and Windows gives a freed id to another process within
  seconds, so `approve undo`, a full check or the server could report the store as held by a
  process that had nothing to do with pxsig. A lock now records a random token, and its holder keeps
  `<store>/reports/.lock-<token>` open for as long as it holds the lock; a lock counts as held only
  while that file is held open, on every OS, with no other program started and no port opened. The
  next command takes a stale lock over and prints "the store lock was stale (…): taken over", naming
  the pid. Locks written by an older pxsig are judged as before.
- **Two commands taking over the same stale store lock at once could both hold the store.** Each
  removed the stale lock and created its own, and the second could remove the first one's new lock.
  A stale lock is now replaced through a claim only one taker can make; the others report the store
  as held.
- **`pxsig doctor` and `check` no longer decode every baseline on each run.** The baseline pair check
  (`baseline-pair-mismatch`) asked the engine to decode every baseline on every run; it now keeps
  each answer in the store's `cache/` folder under the sha256 of the whole `.psig` file, so the
  engine reads only baselines whose bytes changed. A changed record or image is a new key and is
  read again; a cache that is not well formed, or from another pxsig or engine build, is ignored.
  Run from a git checkout of pxsig, the dashboard source check also makes two fewer git calls.
- **`pxsig dashboard check` captures a screen whose last action is a click without a hover.** The
  pointer stayed on the clicked target, and whatever ended up under it (the target itself, or a
  control behind the dialog it opened) showed its hover in some captures and not others: the
  inspector report dialog's header button differed between two runs of the same build. After a
  click as the last action the pointer now goes to the corner and the page settles before the
  capture, as it already did after a scroll.

### Security

- **The container image build checks out the release tag's commit, never a name.** The image
  workflow resolved the release as the bare name `v<version>`, which a branch of the same name would
  have shadowed (release tags are protected; branches named `v*` are not). It now checks out the
  commit of the protected tag, and after a release run only if that is the commit the release built.
  No checkout keeps the job's token in its git config, so the examples run inside the image cannot
  read it.

### Documentation

- **The adapter guide says an adapter is not a project.** `docs/ui/build-adapter.md` gains "An
  adapter is not a project": no `pxsig.config.json` in the adapter's folder and no `projects` entry
  in `pxsig.workspace.json`, where the adapter lives, its one registration (`dashboard.ui` in the
  project's `pxsig.config.json`), and how `pxsig dashboard build` and `pxsig serve` find and load
  it, with a worked file tree for a monorepo. A short "What a faithful adapter keeps" list
  summarises what the contract rules and component sections already require.
- **The adapter guide names `project-empty`.** "An adapter is not a project" in
  `docs/ui/build-adapter.md` says that `pxsig doctor` reports a project with no stories as
  `project-empty`, and that an adapter registered as a project is the usual cause.
- **The region rules an adapter keeps.** The UI contract (`contract.ts`) and
  `docs/ui/build-adapter.md` now state, region by region, what an adapter may not change: the top
  bar on one line at every width, and a toolbar's controls and a row of actions on one line at
  1280 CSS px (R1); one control height per row, with a table's actions at the small size (R2);
  headers, headings and labels in the case of pxsig's copy, never re-cased by the adapter, stat
  labels in capitals (R3); and one way to show a tone, as the plain adapter draws it: the
  value of a stat card, the text of a badge and the glyph of a status badge take the tone's
  colour, while borders, edges and washes stay neutral (R4; later relaxed by contracts 1.6.0 and
  1.8.0, above). "Region rules" in build-adapter.md is
  the layout map; "What a faithful adapter keeps" and the `TopNav`, `Button`, `CardTitle`,
  `StatGroup`, `DataTable`, `StatusBadge`, `Badge` and `Toolbar` sections say the same. No
  component or prop changes, so the contract version stays 1.5.0.
- **Source parity for adapters.** docs/ui/build-adapter.md, "Source parity": an adapter's
  `conformance.json` may pair a contract component with its design system's story (`parity`:
  story, args, the component's props, expected differences with reasons), and this repository
  compares the reference adapter's components with those stories, box model, font and rendered
  alignment, in its screens workflow.
- **The platform packages and the Storybook addon have full READMEs on npm.** Each
  `@pxsig/cli-<platform>-<arch>` README says what the package is, that `pxsig` installs it as an
  optional dependency, how pxsig finds the binary (`PXSIG_BIN` first), which hosts have no package,
  and how to verify the binary (`npm audit signatures`, `gh attestation verify`), with links pinned
  to the release. `@pxsig/storybook-addon`'s README covers its options, how it finds the server,
  the panel and sidebar, the deployed read-only snapshot, and the `pxsig snapshot` it runs on
  `storybook build` (`snapshot: false` turns that off).
- **Badges may be micro caps.** Region rule R3 now has a second exception, set by the contract: a
  `Badge` or `StatusBadge` may be drawn in tracked micro caps (`text-transform: uppercase`), like a
  stat label; the text passed stays as it is. `pxsig dashboard check`'s `casing` rule lets an
  uppercase badge pass and still fails any other re-casing, of a badge or anything else. R4 now
  names a `NavLink`'s count: `countTone` colours its digits.
- **"Top bar" in docs/ui/build-adapter.md**: the collapse order, the minimum supported width (640px,
  graceful to 390px), More's contents, placement and keyboard, and what an adapter's `TopNav`,
  `NavList` and `NavEnd` must do; the `TopNav`, `NavList`, `NavLink` and `NavEnd` sections say the
  same. `NavEnd`'s section no longer says the dashboard hides its children with container queries
  on its `className`. docs/ui/features.md lists the top bar's wide, narrow and compact states.
- **The plain adapter is checked in pxsig on every change.** [Building a UI adapter](docs/ui/build-adapter.md#verify)
  says that the plain adapter, the shape an adapter starts from, is rendered on every change in
  both themes, strict and twice. It fails the run on a plain screen to review, as the reference
  screens do.
- **The spec says what changes a format's version.** `docs/spec.md` gains "Versioning": each
  format's version (the spec v1 record, the `.psig` container, the manifest), what is additive at
  the same version (a new optional key or `.psig` section, which readers ignore or skip), what needs
  a new version, and that exit codes and verdict states are closed lists whose change is a breaking
  change. A test pins the versions and both lists to the code and the spec. What the engine and
  the CLI pass each other is an internal protocol of one release, held together by the version
  check (`engine-old`) and the CLI's refusal of rows without the color rule, not a public format.

## 0.7.6 - 2026-11-10

The decisions release. No committed log line says who decided or why: approval, accessibility,
repair and integrity records drop `by`, a decision's batch name is pxsig's own, and a reason stays
on the machine in the store's git-ignored `reports/`, beside an opaque `ref` in the committed line.
Reject asks for an optional reason, which opens a rejection that lasts until the entry passes or a
person approves it or dismisses the reason: a packet of full-size crops and `rejection.md` in
`reports/rejected/`, a "Rejected" note with Copy for an agent in the dashboard, and `pxsig
rejected` and `pxsig_rejected` for assistants. Text capture is on by default: each render records
the text it draws, and `pxsig check`, the inspector, `pxsig entry`, `pxsig list` and MCP label a
change as copy, reflow, moved or restyled text, labels only, never a verdict. The dashboard names
the React Compiler, the engine's built-in `oxc` compiler included. The published packages carry the
metadata registry scanners such as Socket look for. The server runs each project's decisions one
after another, and a fast review session no longer returns to the entry just approved or stalls
with Approve disabled.

### Upgrading from 0.7.5

- **`approvals.identity` is no longer read.** Remove `approvals.identity` from pxsig.config.json; who approved is the commit's author and the pull request's reviewer (`pxsig approve log --trace`).
- **New approval log lines carry no `reason`.** A tool that read `reason` from approvals.ndjson reads it from `pxsig approve log --json` (`reason`) on the machine where the decision was made, or keeps its own record keyed by the line's `ref`.
- **New accessibility log lines carry no `reason`.** Read the reason from `<store>/reports/decisions.ndjson` (`log: "a11y"`, by `ref`) on the machine where the decision was made.
- **Undo lines carry `undo: { in, from }` instead of the reason text.** A tool that parsed "undo <batch>" from `reason` reads the undone batch from `batch` (`<batch>-undo`) and `undo.from` for snapshot or git.
- **A decision's batch name is pxsig's own.** A client that sent its own batch names reads the batch from the answer (`entry.batch` for an approve, `batch` for a prune); pxsig's CLI, dashboard and Storybook panel need nothing.
- **`approve log` has no "By" column; `--json` rows have no `by`.** A script that read `by` from `approve log --json` uses `--trace` for the commit and pull request.
- **The integrity entry's `approval` is `{ at, via, batch }`.** Use `pxsig approve log --trace` for who approved.
- **Doctor gains the setup findings `approvals-identity` and `log-legacy-personal`.** Remove `approvals.identity` from pxsig.config.json, or set `integrity.severity` for the code; old lines stay (the log is append-only, and git history keeps them either way).
- **Doctor gains the setup finding `reports-not-ignored` (warn).** Add `reports/` to the store's .gitignore, or set `integrity.severity` for the code.
- **The instruction `pxsig setup` prints gains one line.** Add the line to the assistant's instruction file (`pxsig setup --print` prints the whole instruction).
- **Reject asks for an optional reason.** A script that clicks Reject (or presses R) then presses Enter, or clicks the row's Reject; or set `rejections.note.ask: false` in `pxsig.config.json` to reject at once, as before.
- **`unreview` and `a11y-unreview` also close the entry's open rejection, and an assistant cannot clear a person's rejection.** An assistant that cleared rejections asks the person, who clears it in the dashboard.
- **`/__pxsig/status` and the static report carry no reasons.** Read the reasons from `/__pxsig/data` (same-origin).
- **Nothing to do:** `pxsig migrate` lines carry no old path; the trail it copies loses `reason`; `approval-plan.json` and `repairs.ndjson` have no `by`; A reason is kept in `<store>/reports/decisions.ndjson`, only when `reports/` is git-ignored; otherwise the CLI says it was not kept; `approve log` reads a batch's reason from the local file; `pxsig snapshot` always gives `reason: null`; the Storybook addon panel has no "Reason" column; An approve or prune reason is stored as one line; Each React analysis names its compiler; The published engine is about 3 MB larger; The approval and accessibility logs gain a `ref` key on each new line; The store writes `reports/rejections.json` and `reports/rejections.ndjson`; A rejection's note is kept only when the store's `reports/` is git-ignored; The store writes `reports/rejected/` while a rejection is open; Text capture is on by default; `pxsig doctor` has a Text row; check.json rows carry `textDiff`; The check cache starts afresh; `pxsig list`'s Why column and summary.md name the text kind; MCP `pxsig_list` and `pxsig_check` entries carry `textKind`, `textState` or `textSummary`.

### Breaking changes

- **`approvals.identity` is no longer read.** No approval, accessibility or repair log line, approval
  plan or integrity entry carries a `by`, whatever the key says: pxsig no longer reads the git
  email or `$USER` for any of them. A config that still has the key loads as before (any value),
  and `pxsig doctor` reports it (below). Lines written before 0.7.6 keep their `by`; nothing
  rewrites them, and `approve verify --since` passes on a log with both.
  To update: remove `approvals.identity` from pxsig.config.json; who approved is the commit's author
  and the pull request's reviewer (`pxsig approve log --trace`).
- **New approval log lines carry no `reason`.** `approvals.ndjson` is committed; a reason given
  with an approval (`approve plan --reason`, `check --update --reason`, a `reason` sent to
  `/__pxsig/approve` or `/approve-story`) now stays on the machine, beside the line's `ref`
  (below). `check --update` without `--reason` and `approve verify --adopt` no longer write a
  fixed text: `via` (`check-update`, `adopt`) says how. Lines written before 0.7.6 keep their
  `reason`; nothing rewrites them, and `approve verify --since` passes on a log with both.
  To update: a tool that read `reason` from approvals.ndjson reads it from
  `pxsig approve log --json` (`reason`) on the machine where the decision was made, or keeps its
  own record keyed by the line's `ref`.
- **New accessibility log lines carry no `reason`.** An `a11y-accept` reason and the
  `pxsig a11y --prune --reason` text leave `a11y-decisions.ndjson` for the local file.
  To update: read the reason from `<store>/reports/decisions.ndjson` (`log: "a11y"`, by `ref`) on
  the machine where the decision was made.
- **Undo lines carry `undo: { in, from }` instead of the reason text.** `in` is `terminal`
  (`pxsig approve undo`) or `dashboard` (`unreview`); `from` is `snapshot` or `git`. The PR
  summary's count by route reads the field (and an old line's "(dashboard)" reason).
  To update: a tool that parsed "undo <batch>" from `reason` reads the undone batch from `batch`
  (`<batch>-undo`) and `undo.from` for snapshot or git.
- **`pxsig migrate` lines carry no old path; the trail it copies loses `reason`.** Each migrated
  baseline's line has a `ref` and the pxsig version, and no "moved from <old path>" reason; each
  copied line gains a `ref`, and its reason is kept beside it in the new store's
  `reports/decisions.ndjson`.
  To update: nothing to do; the old paths are in the migration's commit.

### Behaviour changes

- **A decision's batch name is pxsig's own.** `POST /__pxsig/approve` and `/__pxsig/a11y-prune`
  keep a request's `batch` only when it has the shape pxsig makes (`<time>-<via>`, as
  `pxsig approve apply` and `pxsig a11y --prune` send, or an undo's `-undo`). Any other batch is
  replaced by the server's own name (`<time>-<via>`, `<time>-prune` for a prune), never refused,
  so a client cannot write free text into the committed `approvals.ndjson` or
  `a11y-decisions.ndjson`. Until now the server cut it to letters, digits, `_`, `.` and `-` and
  logged it.
  To update: a client that sent its own batch names reads the batch from the answer
  (`entry.batch` for an approve, `batch` for a prune); pxsig's CLI, dashboard and Storybook panel
  need nothing.
- **`approve log` has no "By" column; `--json` rows have no `by`.** The table is When, Via,
  Entries, Reason, Batch, and `--trace` adds Commit and PR. A `by` on a line written before 0.7.6
  is never shown. `pxsig migrate` writes no `by` on its lines and drops `by`
  from the trail it copies.
  To update: a script that read `by` from `approve log --json` uses `--trace` for the commit and
  pull request.
- **The integrity entry's `approval` is `{ at, via, batch }`.** In `reports/integrity.json`,
  `/__pxsig/integrity` and `pxsig doctor --json`; it no longer has `by`.
  To update: use `pxsig approve log --trace` for who approved.
- **`approval-plan.json` and `repairs.ndjson` have no `by`.** Both are in the store's git-ignored
  `reports/`.
  To update: nothing to do; both are local.
- **Doctor gains the setup findings `approvals-identity` and `log-legacy-personal`.**
  `approvals-identity` (warn for `git-email`, info for `none` or any other value) while the config
  still sets the key; `log-legacy-personal` (info, with a count) while `approvals.ndjson` or
  `a11y-decisions.ndjson` has lines from before 0.7.6 that carry a person's reason or a `by` (a
  reason pxsig wrote itself, such as an undo's or `check --update`'s default, is not counted).
  Shown by `pxsig doctor`, `pxsig_doctor` and Diagnostics. Like every setup warning they do not
  change `doctor`'s exit code, `--fail-on` included; `integrity.severity` can change either
  severity (`error` makes `doctor` exit 2).
  To update: remove `approvals.identity` from pxsig.config.json, or set `integrity.severity` for
  the code; old lines stay (the log is append-only, and git history keeps them either way).
- **A reason is kept in `<store>/reports/decisions.ndjson`, only when `reports/` is git-ignored;
  otherwise the CLI says it was not kept.** One line per decision reference:
  `{ at, ref, log, id, batch, via, reason, pxsig }`, no name, host or path. pxsig asks
  `git check-ignore` only when a reason is given (never for a dashboard approval, and the server
  never blocks on it); outside a repository the reason is kept. When `reports/` is not ignored,
  `approve apply`, `check --update` and `a11y --prune` print
  `Reason not kept: <store>/reports/ is not git-ignored. pxsig doctor shows the fix.` once, the
  decision goes through and exit codes are unchanged; `approve plan` writes no reason into
  `approval-plan.json` and shows `Reason: not kept (reports/ is not git-ignored)`.
  To update: nothing to do when the store's reports/ is git-ignored (every store pxsig init made);
  otherwise add `reports/` to the store's .gitignore.
- **`approve log` reads a batch's reason from the local file.** By any of the batch's refs in
  `reports/decisions.ndjson`, else the reason a line written before 0.7.6 carries, else none; a
  clean clone, or a local file that is missing or broken, shows no reasons and exits 0.
  To update: nothing to do; reasons show only on the machine where they were given.
- **`pxsig snapshot` always gives `reason: null`; the Storybook addon panel has no "Reason"
  column.** The snapshot is published with `storybook build`; it never reads the local file, and
  shows no reason from older lines either. The key stays (snapshot version 1).
  To update: nothing to do; the reason for a baseline change is in the pull request that
  committed it.
- **Doctor gains the setup finding `reports-not-ignored` (warn).** Shown by `pxsig doctor`,
  `pxsig_doctor` and Diagnostics while git would pick up the store's `reports/`. Like every setup
  warning it does not change `doctor`'s exit code; `integrity.severity` can change its severity
  (`error` makes `doctor` exit 2).
  To update: add `reports/` to the store's .gitignore, or set `integrity.severity` for the code.
- **An approve or prune reason is stored as one line.** Control characters, line breaks and
  bidirectional overrides become spaces, as a rejection note's do; the limit stays 500 characters.
  To update: nothing to do.
- **Each React analysis names its compiler.** `pxsig react` prints a `compiler:` line
  (`babel-plugin-react-compiler 1.0.0 with @babel/core 7.29.7`, or `oxc_react_compiler 0.143.0
  (built-in, experimental)`); `pxsig doctor`'s `react-compiler` finding says which compiler a run
  would use and why; `pxsig_react`'s `backend` adds `name` and `label`; the React SARIF file
  names the compiler as its tool extension; `react.json`'s `backend.name` is `babel` or `oxc`, and
  `backend.babel` is null for `oxc`.
  To update: nothing to do for a project that keeps the default; a script that matched the
  doctor line `babel-plugin-react-compiler <v> with @babel/core <v>` exactly matches its start.
- **The published engine is about 3 MB larger** (the built-in compiler, cargo feature
  `react-oxc`, now in every release build and in the engine's SBOM).
  To update: nothing to do.
- **The instruction `pxsig setup` prints gains one line:** "Before fixing a rejected pxsig entry,
  read its reason and images (pxsig_rejected, or `pxsig rejected`); after the fix, re-check those
  ids." `pxsig setup` never changes an instruction file that exists.
  To update: add the line to the assistant's instruction file (`pxsig setup --print` prints the
  whole instruction).
- **Reject asks for an optional reason.** In the dashboard and the Storybook panel, Reject, R and
  the Accessibility section's Reject open a row under the header with one field, Reason (one line,
  at most 280 characters). Enter or the row's Reject rejects, with or without a reason; Esc or
  Cancel closes the row with no decision. Before, Reject and R rejected at once.
  To update: a script that clicks Reject (or presses R) then presses Enter, or clicks the row's
  Reject; or set `rejections.note.ask: false` in `pxsig.config.json` to reject at once, as before.
- **`unreview` and `a11y-unreview` also close the entry's open rejection, and an assistant cannot
  clear a person's rejection.** The MCP's token may still reject and clear a rejection it made;
  clearing a rejection a person made, or gave a reason for, is refused (403, "clearing a person's
  rejection needs a person: …"), as clearing a person's approval or accept already was.
  To update: an assistant that cleared rejections asks the person, who clears it in the dashboard.
- **`/__pxsig/status` and the static report carry no reasons.** `/status` is read by Storybook's
  origins, so its `review` entries leave `note` out; `pxsig report` leaves out every `note` and the
  open rejections, since a static report is made to be shared.
  To update: read the reasons from `/__pxsig/data` (same-origin).
- **The approval and accessibility logs gain a `ref` key on each new line.** Lines already written
  are unchanged, and `pxsig approve verify`, `log` and `undo` read both.
  To update: nothing to do; a tool that matched a log line's keys exactly allows `ref`.
- **The store writes `reports/rejections.json` and `reports/rejections.ndjson`** once an entry is
  rejected.
  To update: nothing to do when the store's `reports/` is git-ignored (every store `pxsig init`
  made); otherwise add `reports/` to the store's `.gitignore`, so notes are kept (while it is not
  ignored, a rejection opens with no note).
- **A rejection's note is kept only when the store's `reports/` is git-ignored.** The open
  rejection (`reports/rejections.json`, `rejections.ndjson`) is held to the same check as a
  decision's reason: while git would pick up `reports/`, a reject or a11y-reject with a `note`
  still opens the rejection, with `note: null`, and the server's answer says the note was not kept
  (`notice`: `Note not kept: <store>/reports/ is not git-ignored. pxsig doctor shows the fix.`,
  and `noteKept: false` on the decision), with the same line in the server's log. pxsig asks
  `git check-ignore` only for a reject with a note, never blocking; outside a repository the note
  is kept.
  To update: nothing to do when the store's reports/ is git-ignored (every store pxsig init made);
  otherwise add `reports/` to the store's .gitignore.
- **The store writes `reports/rejected/` while a rejection is open.** Only while git leaves the
  store's `reports/` out: otherwise no packet is written, the open rejection says why
  (`packetError`), and `pxsig doctor`'s `reports-not-ignored` finding now names rejection packets
  too.
  To update: nothing to do when the store's `reports/` is git-ignored (every store `pxsig init`
  made); otherwise add `reports/` to the store's `.gitignore`, or set `rejections.packet: false`.
- **Text capture is on by default.** Every render writes its text record beside its PNG
  (`renders/latest/<id>.boxes.json`, git-ignored with the rest of `renders/`), and every baseline
  approved after upgrading carries it as a `boxes` section: the strings the baseline image already
  shows, committed with it, never a form field's value. Baselines approved before stay as they are
  ("no text record" until next approved). A story's render takes about 2 ms more (a
  dashboard-sized screen about 9 ms; about 1% of the render or less), and its baseline about
  0.5 KB more (a dashboard-sized screen about 2.4 KB).
  To update: nothing to do to keep checking as before: gates, verdicts and exit codes are
  unchanged. To keep text out of new baselines, set `"text": false` in `pxsig.config.json` (or
  `defaults.text` in `pxsig.workspace.json`); `--no-text` or `PXSIG_TEXT=off` turns it off for one
  run, `parameters.pxsig.text: false` for one story's entries.

- **`pxsig doctor` has a Text row** (and `text` in `--json`): whether text capture is on, and how
  many of the manifest's baselines carry a text record.
  To update: nothing to do; a script that reads `pxsig doctor --json` gets one more key.
- **check.json rows carry `textDiff`** when the render has a text record (text capture is on by
  default).
  To update: nothing to do; a script that reads check.json rows gets one more key, and nothing
  else in the row changes.
- **The check cache starts afresh.** Its key now covers each render's text record, environment and
  the text tolerances, so the first check after upgrading compares every entry again. A passing
  entry whose text changed also gets a full-resolution pixel diff for its label.
  To update: nothing to do.
- **`pxsig list`'s Why column and summary.md name the text kind.** After an entry's first reason
  (`pxsig list`) or its reasons (summary.md's table of changed entries) comes `· text: copy,
  reflow` (or `copy`, `moved`, `restyled`) when its text was compared; nothing for a pixel change.
  To update: nothing to do; a script that parses the Why column or summary.md's table sees the
  suffix after the reasons, and every count, verdict and exit code is unchanged.
- **MCP `pxsig_list` and `pxsig_check` entries carry `textKind`, `textState` or `textSummary`**
  when the row has text labels; `pxsig_entry` also carries `textDiff` and `textLines`.
  To update: nothing to do; a client gets more keys, and no key it read before changes.

### Added

- **The dashboard names the React Compiler.** Diagnostics › React › Compiler's title names the
  compiler of the last analysis: "React Compiler (babel-plugin-react-compiler 1.0.0)", or "React
  Compiler (built-in, oxc 0.143.0, experimental)" for `react.compiler: "oxc"`, whose side panel
  shows no Babel row. With `"oxc"` the "not installed" message does not appear, since the built-in
  compiler needs no packages. Help › React Analysis has the compiler choice (`"auto"`, `"babel"`,
  `"oxc"`) and what "experimental" means.
- **`"react": { "compiler": "oxc" }`: the compiler analysis without Babel.** The engine has a
  built-in React Compiler, `oxc_react_compiler` 0.143.0 (the React Compiler's Rust port,
  experimental), and `react.compiler: "oxc"` runs the analysis with it: no
  `babel-plugin-react-compiler` or `@babel/core` needed, several times faster, in an engine process
  of its own, so a file that crashes the compiler is a `compiler-error` and the others still
  compile. It answers each component and hook as the Babel analysis does (compiled with its memo
  cache size, skipped and why, opted out, a compiler error), and the alerts, `react.json`, the
  dashboard and `pxsig_react` keep their shape. It follows the React Compiler's main branch, so it
  can differ from the released Babel plugin on a few functions: a project that builds with the
  Babel plugin keeps the default. `react.compiler: "babel"` names the Babel plugin, which `"auto"`
  (the default) still means. The engine also answers `pxsig react-compile` directly.
- **pxsig_rejected and pxsig rejected: open rejections with reasons and crops.** The MCP tool
  `pxsig_rejected` (read-only, no server needed) and the command `pxsig rejected [ids…]
  [--kind visual|a11y] [--closed] [--prompt]` list the open rejections: each reason, newest first,
  with who gave it (an assistant's is labelled as one), the checks since, the metrics, the changed
  regions with their full-size crops, the packet folder, one paragraph for the fix (`prompt`) and
  the re-check command, which the answer repeats for every entry shown. Crops are file references
  (store-relative; relative to the current folder in the CLI); `images: "crops"` returns them
  inline, `full` also the baseline, current and mask images, at most 18 per call. `closed: true`
  (`--closed`) reads the last closed rejections from the log, text only. `pxsig rejected --prompt`
  prints one paragraph per open rejection, for a session-start hook (docs/agents.md; `pxsig setup`
  installs none). `pxsig_status` gains `openRejections`; `pxsig_list` gives a rejected entry's
  `note`, and `rejectedBefore: true` on a changed entry whose rejection is still open;
  `pxsig_entry` gains `rejection` and `images: ["crops"]`; `pxsig_check` gives each checked entry
  that had an open rejection as `closed: passes` or `open: still differs`; `pxsig_review` takes a
  `note` with `reject` and `a11y-reject`, kept as an assistant's; `pxsig entry` shows a Rejection
  block. The MCP server's instructions say to read `pxsig_rejected` before a visual fix.
- **The dashboard shows a rejection's reason and hands it on.** A rejected entry's note reads
  "Rejected. Reason: …" with the re-check command, **Edit reason** (the reason's row again,
  prefilled; the inspector stays on the entry) and **Copy for an agent**: one paragraph with the
  reason, the goal, where the rejection packet is and the re-check command, in the words the
  packet, the CLI and MCP use. An entry checked again since its rejection, which still differs,
  shows "Rejected earlier: …" with **Dismiss reason** (`rejection-dismiss`). The review session's
  summary copies every rejected entry's paragraph, and the inspector's Files section links the
  entry's rejection packet. A reason the server did not keep (the store's `reports/` is not
  git-ignored) and a packet it could not write say so under the header. `/__pxsig/data` carries
  `settings.rejections.note.ask`, `paths.rejected` and each open rejection's `prompt`.
- **A rejection keeps its reason.** `POST /__pxsig/reject` and `/a11y-reject` take an optional
  `note`: one line of plain text, at most 280 characters (control characters and line breaks
  become spaces). The reason is stored with the decision and opens the entry's **open rejection**
  (`<store>/reports/rejections.json`), which outlives the decision: a re-check still clears the
  decision and the entry waits for a person again, but the rejection, its reasons and the checks
  since stay until the entry passes (or has no new accessibility violations), a person approves
  it or accepts its violations, the rejection is undone, a person dismisses the reason
  (`POST /__pxsig/rejection-dismiss {id, kind}`, a person's only), or the entry leaves the
  manifest. `<store>/reports/rejections.ndjson` logs every event, so a reason outlives its
  rejection. `/__pxsig/data` carries the open rejections (`rejections`) and the reasons. A reason
  sent through the MCP's token is kept as an assistant's (`via: mcp`) and never replaces a
  person's.
- **Every decision carries an opaque reference.** Approve, reject, accept, unaccept, prune, undo
  and dismiss get a `ref` (`d_` and 16 random characters, with no time, host, user or entry in
  it), kept in the decision files and in the `approvals.ndjson` and `a11y-decisions.ndjson` lines.
  A rejection's reason stays in the store's git-ignored `reports/` only, never in a committed file.
  Nothing sends the reference anywhere.
- **Rejection packets: full-size crops of the changed regions and rejection.md, in the store's
  reports/, never committed.** An open rejection gets `<store>/reports/rejected/<id>/`
  (`<id>.a11y/` for accessibility): `rejection.md` (the reason in a fenced block, the goal, what
  changed, the changed regions with their crops, the text labels, the checks since and the re-check
  command), `rejection.json` (the same facts, for tools), `baseline.png`, `current.png`, `mask.png`
  and `crops/<n>.baseline.png`, `.current.png`, `.diff.png`, cut at full size from the engine's
  `diff`, padded, merged where they overlap and upscaled so a shift of a few pixels shows. Written
  after a reject, refreshed after each check of the entry (the server's and a full check), removed
  when the rejection closes; the server serves the files to its own origin only
  (`/p/<project>/reports/rejected/…`). Configured by `rejections` in `pxsig.config.json`
  (`note.ask`, `packet`, `crop.pad`, `crop.max`, `crop.scale`, `crop.annotate`, `structure`;
  docs/configuration.md#rejections). Every path in a packet is relative, and nothing in it
  approves.
- **Text capture records the text each render draws (on by default).** Right after the screenshot,
  pxsig reads every DOM Text node the render draws (its string, a box per line in the screenshot's
  frame, its font facts, a path and a unique key) and the painted element boxes around it
  (backgrounds, borders, shadows, `svg`, `img`), and writes them beside the PNG as
  `renders/latest/<id>.boxes.json`, the render's text record. A baseline approved from that render
  (in the dashboard, `pxsig approve`, or `check --update`) stores the record as its `boxes`
  section, deflated, and `pxsig cat` prints its strings, so `git diff` of a baseline shows a copy
  change. It is the groundwork for labelling a change as copy, reflow, moved or restyled text, and
  labels nothing yet. Reading changes no pixel: renders, gates, verdicts, exit codes and check.json
  rows are the same with it on or off. Left out: text outside the frame or clipped by an `overflow`
  ancestor, invisible text, text under an open dialog it is not part of, text under the entry's
  `ignore` masks and the new `text.ignore` selectors, iframes, and every form field (a field's value
  is never read). Off for one run with `--no-text` or `PXSIG_TEXT=off`, for one story with
  `parameters.pxsig.text: false`. In pxsig's own repository, the dashboard's screens record theirs.
- **`pxsig check` labels the text change in each row (`textDiff`).** When a render has a text
  record and its baseline has one too, the engine compares the two and the row in check.json gains
  `textDiff`: the entry's kind (`copy`, `copy-reflow`, `moved`, `restyled`, or `pixel` when changed
  pixels lie outside every text change), the changes (a string's old and new text, a run's move,
  the font facts that differ, a run added or removed, and which copy change pushed a moved run),
  their counts, and the changed pixels inside and outside the changed text. A painted box (a card,
  a tile, a pill) or the capture itself grown or moved by a copy change counts as part of the
  reflow, and a change that drew no changed pixel (text under a dialog) gets no label. Text is
  compared only when the render and its baseline were made in the same environment (the
  environment id the pixel check reports): otherwise `textDiff` is `{ "v": 1, "state":
  "env-differs" }`, since text boxes differ across operating systems and fonts. A baseline with no
  text record reads `no-baseline`; a record that does not read, `error`. A passing entry whose text
  changed is labelled too and still passes. Labels only: the gate, its reasons, `pass`, every
  verdict and exit code are the same with text capture on or off. The dashboard, `pxsig entry`,
  `pxsig list` and MCP do not show the labels yet.
- **`text.movePx`, `text.edgePx` and `text.noisePx`.** The tolerances the labels use: how far a
  box may move and still be in place (0.5 px), how far around a text run a changed pixel still
  belongs to it (2 px), and how many changed pixels outside text a text label still allows (0). A
  bad value is a warning and its default. Labels only.
- **The engine's `check` takes `--env`** (an env plan, as `baseline --env` takes; the server's
  `check` takes it as `env`), naming each render's environment.
- **Text labels in the dashboard's inspector.** An entry whose check row has text labels shows a
  badge beside its verdict (Copy, Copy, reflow, Text moved or Text restyled; none for a pixel
  change), and a Text section in the side panel after Pixel Changes: the summary, then each change
  as one sentence in the words `pxsig entry` uses (a space shown as `␠`). Choosing a change shows
  its box on the stage, as a region does. When nothing was compared the section says why: no text
  record in the baseline (one is recorded at its next approval), another environment, or a record
  not read; or that no text changed. Help has a Text Labels section. Labels only: the gate, every
  verdict, the decision buttons and the review queue are the same with or without them.
- **Text labels in `pxsig entry`, `pxsig list`, MCP and summary.md.** A check row's `textDiff` is
  now said in the same words everywhere: `pxsig entry` shows a Text block after the gate reasons
  (the kind, then one sentence per change, such as `Copy: "1" → "1␠" (whitespace only: a space
  added)` or `"new · of 1" moved 4.2px right, and 2 more runs the same way, pushed by the copy
  change "1" → "1␠"`, then the changed pixels outside text), and `--json` carries `textDiff` and
  `textLines`. MCP `pxsig_entry` carries `textDiff` in full and `textLines`; each listed entry
  carries `textKind` and `textSummary`, or `textState` when text was not compared. A row whose
  environment differs from its baseline's says that text is compared only within one environment,
  and that a render from this environment approved as the baseline gives it labels. Labels only:
  every state, verdict, exit code, SARIF result and JUnit outcome is the same with or without them.
- **`pxsig list --text <kind>` and `pxsig_list`'s `text`.** Keep the entries whose text labels are
  one kind (`copy`, `copy-reflow`, `moved`, `restyled`), or `any` text change. With no state named,
  every state is searched, since a copy change under the gate still passes.

### Changed

- **Package metadata for registry scanners.** `pxsig`, `@pxsig/storybook-addon` and the
  `@pxsig/cli-<platform>-<arch>` packages name their website (`homepage`) and bug tracker
  (`bugs`); the platform packages also name their author. Each platform package now has an entry,
  `require('@pxsig/cli-<platform>-<arch>')`, which gives its binary's path, and a self-test,
  `node --test` in its folder, which runs the binary once (`--version`). pxsig still finds the
  binary by its path, so installs work as before. Scanners such as Socket no longer report these
  packages as empty or as having no author, website, bug tracker or tests.

### Fixed

- **Typing in a field in the Storybook panel's inspector no longer triggers A or R.** The panel's
  keys skip text fields, as the dialog's already did, so typing a reason cannot approve or reject.
- **A review session no longer goes back to the entry just approved.** The server's decision
  event arrives just before its answer; the inspector's refresh from that event could run after
  the move to the next entry and put the entry just approved back, with Approve disabled. The
  refresh now applies to the entry the inspector is on when it runs.
- **Approving quickly no longer stalls a review session.** The next entry was picked from the data
  shown before the server's refresh arrived, so a quick approve could land back on an entry just
  approved, with Approve disabled. The session now skips the entries decided in it, A no longer
  approves an entry already approved, and a reload during a session reopens the session on its
  first undecided entry (the address carries `&session=`).
- **Overlapping decisions on the same project are no longer able to lose one.** Two decisions sent
  at the same time (two dashboard tabs, or MCP and the dashboard) each read the project's
  `review.json`, waited for the capture, and wrote the file back, so the later write could drop
  the earlier decision. The server now runs each project's decisions (visual and accessibility,
  and approving a whole story) one after another; a decision that fails does not hold up the next.

### Documentation

- **npm's pxsig page shows the full README.** The published `pxsig` package carries the
  repository's README (the introduction, screenshots, comparison and features GitHub shows) instead
  of a shorter reference. Its links lead to GitHub at the release's tag and its screenshots load
  from raw.githubusercontent.com at that tag. What the package holds and exports, its peer
  dependencies and the network it uses moved to `docs/package.md`. Nothing changes
  for code that uses pxsig.

## 0.7.5 - 2026-11-07

The React release. `pxsig react` and `pxsig check --since` compare the project's own React
Compiler verdict on changed files with the merge base, and opt-in render counting flags entries
React was still committing at capture: alerts only, never a gate. The dashboard gains a React view,
a progress strip, an Overview card and an inspector section, keeps Help in the top bar at every
width, and overlays the React side panel when narrow; decisions do less work and say when they are
under way. No command, message or answer prints an absolute path. The engine carries the React
Compiler's Rust port for a later opt-in; published engines leave it out.

### Upgrading from 0.7.4

- **`pxsig doctor` after a first check.** A script that matched "No errors" in doctor's output while it exits 1 reads the exit code (or `--json`'s `summary`); one that relied on `storybook-unreachable` with a build present reads `sources.storyIndex.build`.
- **No absolute path in "the pxsig binary is missing" from `pxsig check`, or in the server's "the dashboard is not built".** A script that matched the absolute path in one of these messages matches the relative path instead.
- **No absolute paths in doctor's machine rows, the server's integrity log or setup errors.** A script that matched an absolute path in one of these messages matches the relative path or the name instead.
- **`pxsig doctor --json` and `pxsig_doctor` give machine paths relative, never absolute.** A script that read `machine.settings` or `machine.tokens` as an absolute path resolves it against the workspace root, or expands a leading `~/` to the home folder.
- **The paths a person pastes or opens are relative to the current folder.** Run the pasted line, or open the path, from the folder the command ran in.
- **No absolute paths in setup output.** A script that read `preflight.engine.path` or `preflight.chromium.path` as a file path runs `pxsig config --json` for the engine's path, or Playwright's `chromium.executablePath()`; one that read `init --json`'s `wrote` resolves each entry against the folder it ran in.
- **Nothing to do:** The inspector says when a decision is under way, and waits for the next entry to be drawn; The dashboard's top bar keeps Help visible at every width; `pxsig check --since` / `--changed` analyses the changed React files with the project's React Compiler; `pxsig doctor` has a React line.

### Behaviour changes

- **The inspector says when a decision is under way, and waits for the next entry to be drawn.**
  While the server answers, the button reads "Approving…", "Rejecting…" or "Accepting…" in a box
  that is `aria-busy` and shows the progress cursor; every decision button stays disabled, as
  before. After moving on, Reject and Approve, and the A and R keys, stay disabled until the next
  entry's images are drawn, so a second click or key press aimed at the last entry cannot decide
  the new one. Keys pressed meanwhile are dropped, not queued. Reject and Approve keep the width of
  their longer label, so they never move.
  To update: nothing to do. Scripts that drive the dashboard should wait for Approve to be enabled
  before clicking it (Playwright's `click` does) and not press A or R before the entry is drawn
  (the stage's `aria-busy` clears when it is).
- **`pxsig doctor` after a first check.** With nothing answering at `storybook.url`, doctor reads
  the index of the build in `storybook.staticDir` (the one `check` serves) instead of a static scan
  of the story files: the header says `index: Storybook build (<folder>)`, and `--json`'s
  `sources.storyIndex` has `source: "storybook"`, `reachable: false` and `build`. The `register`
  repair still needs a running Storybook. When every finding is a new entry (`unbaselined`), Next
  is `pxsig serve`, to review and approve them, not `pxsig doctor --repair`. The Settings row is
  gone (no command writes `settings.json` in this version; `--json` keeps `machine.settings`). The
  verdict line agrees with the exit: when warnings fail `--fail-on` (the default `warn`), it reads
  "2 findings at or above --fail-on warn, 0 errors" instead of "No errors; …". The exit codes are
  unchanged.
  To update: a script that matched "No errors" in doctor's output while it exits 1 reads the exit
  code (or `--json`'s `summary`); one that relied on `storybook-unreachable` with a build present
  reads `sources.storyIndex.build`.
- **The dashboard's top bar keeps Help visible at every width.** At a narrow width the other
  section links (Diagnostics first) move into the More menu and Help stays in the bar, with an
  adapter on UI contract 1.4.0 (the reference adapter is).
  To update: nothing to do; an adapter written for 1.3.0 or earlier keeps moving Help into its menu
  until it maps `keep` and sets `"contract": "1.4.0"` in its conformance.json.
- **No absolute path in "the pxsig binary is missing" from `pxsig check`, or in the server's "the
  dashboard is not built".** `pxsig check` names the missing engine binary relative to the current
  folder (`./…`, `../…`, or `~/…` when the current folder is outside the home folder). The
  server's 404 for `/report/` without a dashboard build names the folder relative to the workspace,
  else `~/…` under the home folder, else relative to the workspace (`../…`), as `pxsig doctor
  --json` does. Before, both printed absolute paths, which name the user.
  To update: a script that matched the absolute path in one of these messages matches the relative
  path instead.
- **No absolute paths in doctor's machine rows, the server's integrity log or setup errors.**
  `pxsig doctor`'s "Approval guard files" row shows the folder relative to the workspace, else under
  the home folder as `~/…` (on every OS), else relative to the workspace (`../…`); before, a folder
  outside the home folder (the approval guard folder of a workspace outside it, on macOS and Linux)
  printed absolute. "no readable manifest at" names the manifest relative to the workspace wherever
  it is printed, the server's "integrity failed" log line too. The setup errors about
  `pxsig.workspace.json` or `pxsig.config.json` (missing, not valid JSON, UTF-16, a bad `projects`,
  `requires` or `label`, a missing project config, a project name already taken), the log line for
  a `storybook.staticDir` with no Storybook build, "the pxsig binary is missing" from `pxsig
  affected`, the static report's "the dashboard is not built", `pxsig dashboard check`'s reference
  and engine messages and `pxsig migrate`'s errors name each file relative to the workspace or the
  current folder, else by its name. An absolute path names the user, and this output is pasted into
  issues and read by assistants.
  To update: a script that matched an absolute path in one of these messages matches the relative
  path or the name instead.
- **`pxsig doctor --json` and `pxsig_doctor` give machine paths relative, never absolute.**
  `machine.settings` and `machine.tokens` are relative to the workspace inside it, else `~/…` under
  the home folder, else relative to the workspace (`../…`). The setup preflight before a manifest
  exists (`preflight.engine.path`, `playwright.path`, `chromium.path`, `storybook.staticDir`) shows
  a path under the home folder as `~/…` where it showed a label (`Playwright's Chromium`, `outside
  the workspace`); a path outside both still shows the label. `pxsig config --json` still has the
  engine's absolute path.
  To update: a script that read `machine.settings` or `machine.tokens` as an absolute path resolves
  it against the workspace root, or expands a leading `~/` to the home folder.
- **The paths a person pastes or opens are relative to the current folder.** `pxsig dashboard
  build` prints `built ./…` and `serve it: PXSIG_DASHBOARD_DIR=./… pxsig serve` (single-quoted when
  the path has a space), `pxsig report` prints the page it wrote as `./…/index.html`, and `pxsig
  entry`'s image paths (`--plain`, `--json`, and the links in a terminal) are `./…`. A path outside
  the current folder is `../…`, or `~/…` when the current folder is outside the home folder. Each
  still works pasted or opened from the folder the command ran in. Before, the first two printed
  absolute paths, which name the user, and the entry's images were relative to the workspace, not
  to the folder the command ran in. `pxsig dashboard build --json` keeps `outDir` absolute.
  To update: run the pasted line, or open the path, from the folder the command ran in.
- **No absolute paths in setup output.** `pxsig init`'s heading names the folder (its path under
  the current folder, else its name) and its list of written files, and `--json`'s `wrote`, are
  relative to the current folder. The error before any config ("no pxsig.workspace.json or
  pxsig.config.json in this folder or above it") names no folder. `pxsig doctor` before a manifest
  (and `pxsig_doctor`) shows the engine, Playwright and Chromium relative to the workspace, or by a
  label outside it (`bundled (@pxsig/cli-<os>-<arch>)`, `PXSIG_BIN (pxsig)`, `Playwright's
  Chromium`), in `--json` too; "no readable manifest at" names the manifest relative to the
  workspace, for `doctor` and `check`. An absolute path names the user, and this output is pasted
  into issues and read by assistants.
  To update: a script that read `preflight.engine.path` or `preflight.chromium.path` as a file path
  runs `pxsig config --json` for the engine's path, or Playwright's `chromium.executablePath()`; one
  that read `init --json`'s `wrote` resolves each entry against the folder it ran in.
- **`pxsig check --since` / `--changed` analyses the changed React files with the project's React
  Compiler** when `babel-plugin-react-compiler` and `@babel/core` are installed in the project,
  while the entries render (two worker threads). One more line after the summary line (the
  counts, then each alert, at most ten), a `react` block in `check.json`, `react` counts on the
  `history.ndjson` line, and a "React (alerts, not blocking)" section in `summary.md` only when
  something is newly skipped or newly found. A project that depends on React (its own or the
  workspace root's `package.json`) but lacks the two packages gets one line saying so; a project
  without React gets none (`pxsig doctor` names it either way). With
  `react.renders`, a `[check] renders:` line counts the entries React was still committing at
  capture. None of it changes the exit code, a gate, `junit.xml` or the `--sarif` file.
  To update: nothing to do. To turn it off: `"react": { "compiler": false }` in
  `pxsig.config.json` (the analysis), or `--no-react` / `PXSIG_REACT=off` (everything React).

- **`pxsig doctor` has a React line.** It names the `babel-plugin-react-compiler` and
  `@babel/core` versions the project has (or that they are not installed, or that React features
  are off and where), each bad `react` value and what it turns off (`react-config`, a warning)
  and the Flow files the last analysis skipped (`react-flow`). `--json` adds `react` (`code`,
  `severity`, `text`). None of them changes doctor's exit.
  To update: nothing to do.

### Added

- **An Originals switch in the inspector shows the baseline and the latest render without
  analysis.** While it is on, the highlight, region outlines and detail tiles are not drawn; the
  Highlight, Regions and Detail tiles switches and the Tolerance slider show disabled and keep
  their own settings, which come back when Originals goes off. Turning it on in Pixel diff or
  Signature cells goes to Side by side, and choosing either of those turns it off. An entry opens
  fitted to the whole image instead of zoomed to its largest change. `O` toggles it, in the dialog
  and in the Storybook panel (where it sits in the side panel's View section). It is view state
  only: not saved between sessions and never sent with a decision. The images are the stored
  renders, trimmed to the story; Help says so.
- **`width` on a dashboard screen** (`src/ui/features.ts`, `fixtures/screens.json`): the
  viewport's width for a narrow layout, 1280 when absent. The React view's side panel has a
  screen at 900 px wide in Compiler and in Renders.
- **`pxsig react [--since <ref> | --files a,b | --all]`.** The React Compiler's verdict on the
  changed files, compared with the merge base: a component or hook it compiled before and skips
  now, a new function it skips, a new reason it skips one, and (with `react.lint`) a new
  Rules-of-React finding on a function that still compiles. Alerts only: exit 0 whatever it
  finds. No Storybook and no browser. It runs the project's own compiler and Babel in worker
  threads for the files its cache does not have, never loads the project's Babel config, and
  writes `<store>/reports/react.json`; while the server holds the store it reads the cache and
  writes nothing. `--all` is the inventory: every module that reaches an entry, compiled or not.
- **React render counting, off by default (`react.renders`).** With `"react": { "renders": true }`
  in `pxsig.config.json`, each render page gets an init script that defines React's DevTools hook
  (or chains onto one that is there) and counts React commits and the components that rendered,
  without React DevTools or any dependency, sending nothing anywhere. Each `check.json` row gets
  `renders` (commits, rendered and mounted components, the top five components with whether the
  React Compiler compiled them, React's build and version, render time on development builds,
  and whether React was still committing at capture); `summary.renderAlerts` counts the entries
  React was still committing. An alert only: it changes no exit code, gate, JUnit result or
  baseline. Format: `docs/spec.md`, "Render counts".
- **The `react` config key** (`compiler`, `lint`, `compilationMode`, `target`, `environment`,
  `exclude`, `renders`), also under the workspace file's `defaults`. Off switches for every React
  feature: `"react": false` (or `"off"`), the config flag `--no-react`, and `PXSIG_REACT=off`. A
  bad value is one warning line, a doctor finding, and the part it belongs to off for the run (a
  bad `renders`: render counting; any other bad key: the compiler analysis), never a failed check
  (`docs/configuration.md`, "`react`").
- **`check --react-sarif <file>` and `pxsig react --sarif <file>`.** The React alerts as SARIF
  2.1.0, in a file of their own: rules `react-compiler/<rule>` (at the function's file and line;
  `warning` when the compiler skips it, `note` for a finding; React's docs page for the rule as the
  help link) and `react-renders/still-rendering` (`note`, at the story file). Never `error`. The
  existing `--sarif` file stays accessibility only, byte for byte.
- **The dashboard's React view (Diagnostics › React).** Compiler: the alerts first, every
  function analysed on demand, and a function's diagnostics, base and entries in a side panel;
  Analyse runs the analysis again. Renders: the entries React was still committing at capture
  first, every entry measured on demand, and an entry's counts in a side panel; Measure renders
  runs a visual check of the entries in scope with counting on, and Cancel stops it. A progress
  strip at the top of every section while either runs (with Skip and Cancel), then how it ended; a
  React card on the Overview; a Still rendering badge in the inspector header, and a React section
  in its side panel (the entry's render counts and the compiler alerts that reach it, each opening
  Diagnostics › React on the function); a React Analysis
  section in Help. Analyse, Skip, Measure renders and Cancel need the dashboard link (disabled
  while the page is read only). Alerts only: nothing here decides anything. Old `#react` and
  `#react-renders` links open the view.
- **The server runs the React analysis** after its startup integrity pass and, with `--watch`,
  after a code edit (compared with `main`; no browser; only the store lock's holder saves
  `reports/react.json`). `/__pxsig/data` has `react` (where the analysis stands, its last results
  and who wrote them), and `/__pxsig/events` sends `react` (running with its file count, done,
  skipped, error) and `check` `progress` and `cancelled`. New routes, each needing the dashboard
  link: `react/analyse`, `react/skip`, `check/cancel` (the entries rendered by then keep their new
  results, the others their last ones) and `check` with `renders: true` (Measure renders: counts
  React renders in that run, also with `react.renders` off). Render counts carry `at` and `prev`
  (the counts of the row they replaced). See docs/server.md.
- **MCP: `pxsig_react`, and React fields in `pxsig_check` and `pxsig_entry`.** `pxsig_react` reads
  the last `reports/react.json` (summary, each alert with its sentence, the functions analysed,
  alerts first) or, with `run: true`, runs the analysis first, as `pxsig react --since` does.
  `pxsig_check` with `since` or `changed_files` adds `react`: the alerts for those files.
  `pxsig_entry` adds the row's `renders`. No tool accepts, approves or silences an alert.
- **The engine's `check --history-extra json|@file`** adds an object's keys to the history line.
- **The engine's `react-plan` and `react-diff`** (and the same two `pxsig serve` methods), and
  `entries` per `graph` file in `affected --json`.
- **Optional peer dependencies `babel-plugin-react-compiler >=1.0.0` and `@babel/core >=7.24`.**
  Installing pxsig installs neither; a project that uses the compiler already has both. To use
  the analysis in a project without them: `npm install -D babel-plugin-react-compiler @babel/core`.
- **The engine has a built-in React Compiler, not used yet.** `pxsig react-compile` runs
  `oxc_react_compiler` 0.143.0, the React Compiler's Rust port, over a batch of files and answers
  each component and hook in the shape the Babel analysis uses: compiled (with its memo cache
  size), skipped and why, opted out, or a compiler error. A file that crashes the compiler is
  isolated as a compiler error; the others still compile. Nothing calls it yet: the compiler
  analysis still uses the project's `babel-plugin-react-compiler`. A later release adds the opt-in
  `"react": { "compiler": "oxc" }`. It is built only with the `react-oxc` cargo feature, which the
  published engines leave off until that release, so their size is unchanged.
- **UI contract 1.2.0: `Switch` and `Slider` take `disabled`.** A disabled control stays visible
  and announced, and does not change. An adapter written for contract 1.1.0 keeps working: while a
  control is disabled the dashboard draws it with the built-in fallback. See
  docs/ui/contract-changes.md.
- **UI contract 1.3.0: `SidePanelLayout`, `SidePanelMain` and `SidePanel`**, three optional
  components taken as a set: records and the details of the one selected, side by side (on a container too
  narrow for both, the panel overlays the records from the right). The panel is a `complementary` landmark named by its title,
  closed by its close button and by Escape; focus moves into it on open and back on close. The
  reference adapter maps them to hydrotik's `ContentLayout` and `SidePanel` (pushed in on the
  right, overlaid on a narrow container, no resize handle or expand button). See docs/ui/contract-changes.md.
  To update: an adapter written for 1.2.0 or 1.1.0 keeps working (the built-in fallback draws all
  three); to draw your own, export all three and set `"contract": "1.3.0"` in its conformance.json.
- **UI contract 1.4.0: `keep` on `NavLink`**, an optional prop: the link never moves into the top
  bar's overflow menu. The dashboard sets it on Help; the reference adapter keeps that link out of
  hydrotik's More menu. See docs/ui/contract-changes.md.
- **UI contract 1.5.0: `TextField`**, an optional component with a fallback: a controlled
  single-line text input with a visible label (`label`, `value`, `onValueChange`, `maxLength`,
  `placeholder`, `onSubmit`, `autoFocus`); Enter calls `onSubmit` with the value. The plain and
  reference adapters map it (the reference adapter to hydrotik's `Input`). Nothing renders it yet.
  See docs/ui/contract-changes.md.
  To update: an adapter written for 1.4.0 or earlier keeps working (the built-in fallback draws a
  native label and text input); to draw your own, export `TextField` and set
  `"contract": "1.5.0"` in its conformance.json.
- **`.psig` files can carry more sections, and pxsig keeps them.** The engine reads and writes
  sections beyond `sig` and `image`, after them in the table, each with an `encoding` (`deflate`,
  raw DEFLATE, or `identity`); `length` and `sha256` stay those of the stored bytes. `pxsig attach`
  keeps every such section byte for byte, as it keeps unknown header keys, so decoding a baseline
  and writing back what was read gives the same bytes. `pxsig cat` (git's textconv) prints a
  `boxes` section's run strings after the header, one a line and JSON-quoted, so a copy change
  shows in a baseline's `git diff`. Nothing writes a `boxes` section yet: text capture comes in a
  later change, and every existing baseline reads, attaches and prints exactly as before. The
  container version stays 1, and older pxsig skips the new sections (docs/spec.md section 5).

### Changed

- **The inspector's Tolerance slider moves from the toolbar to the side panel's Pixel Changes
  section**, beside the counts it decides, so the toolbar with the Originals switch stays on one
  row. In the Storybook panel it moves from the View section to Pixel Changes as well. It still
  shows only when the images' pixels can be read, and is disabled while Originals is on.
  To update: nothing to do for the dashboard's users; a browser script that finds the slider by
  its name ("Tolerance") still finds it, while one that looks for it inside the toolbar or the View
  section looks in the side panel's Pixel Changes section instead.
- **A decision no longer makes every open dashboard fetch all of its data again.** The server's
  `review` event now carries what the decision changed (the entry's decision, and when check.json
  was rewritten, its row and the recounted summary), and the dashboard applies it in place. Other
  events still fetch the data, one fetch at a time with at most one waiting, so a burst of events
  costs two fetches instead of one each. In a large store this saves a multi-megabyte request per
  open page per decision ([docs/server.md](docs/server.md)).
- **A dashboard approval does less work before it answers.** The server's approve reads
  `check.json` once instead of three times, and reads the commit for the approvals log
  (`gitHead`) while the engine writes the baseline, instead of blocking the server on `git`
  afterwards. The log line and the files written are the same.
- **The integrity pass after an approval traces nothing.** `pxsig serve` keeps the last pass's
  tracing of edited files; a pass started by a baseline or render change reuses it while the
  edited files, their modification times and the manifest's entries are the same. A source or
  manifest change, or a pass for any other reason, traces again. The ledger is the same.
- **An approval no longer waits behind an integrity pass.** `pxsig serve` runs a second engine
  process for tracing edited files, so a capture, comparison or decision is answered while a pass
  traces; before, it queued behind every file the pass traced (seconds on a large store). The
  server now has two `pxsig` engine child processes instead of one; both stop with the server.

### Fixed

- **The inspector fits each entry to its own image.** Moving to the next or previous entry could
  leave the stage fitted for the previous entry's image size until Fit was pressed: the fit ran
  before the new entry's images had arrived. The stage now waits for them, and stays busy until
  they are drawn.
- **The inspector's "Queued" note goes when the re-check is done.** After Re-check, "Queued 1
  entry" stayed under the header until another entry was opened. It now goes when the entry's run
  ends; a "Not checked" part, if any, stays.
- **The "Review complete" summary keeps a long `pxsig check …` command inside its dialog.** With
  several rejected entries with long ids, a design system whose dialog lays its content out in a
  grid (the hydrotik adapter) let the summary grow as wide as the command: the dialog scrolled
  sideways to the focused Copy button, so the title and the labels went out of view and the Copy
  tooltip appeared outside the dialog. The summary now shrinks to the dialog's width; the command
  is shortened with an ellipsis (or wraps, on adapters that wrap it) and Copy still copies all of
  it.
- **One transient socket failure no longer fails a whole operation.** On a loaded machine (seen on
  Windows) a single connection to a local server can be reset, refused or run out of socket
  buffers while the server is up. Now the pxsig server status check (`approve --apply`, `doctor`,
  repair's re-check) retries once after 250 ms on a timeout, a reset or a refused connection before
  it says the server is not running; the Storybook reachability check retries once on a reset
  connection; and a story render whose navigation broke (for example `net::ERR_NO_BUFFER_SPACE` or
  `net::ERR_CONNECTION_RESET`) retries once on a fresh page, and a navigation that still fails
  fails only its own entry instead of every entry after it on that page. An answer from the server
  (an HTTP error, Storybook's error screen) is never retried. "The pxsig server is not running"
  now takes about 250 ms longer when the connection is refused, and up to about 3.3 s (was 1.5 s)
  when the status request times out.
  To update: nothing to do; no option, output or exit code changes.
- **`pxsig status` lists NEW entries.** After a first check the human `status` view printed an empty
  `States:` line, because its list of states had no `new` (`status --json` counted them). It now
  shows `+ new N` next to `changed`, and every human view (`status`, `list`, `check`, `doctor`)
  marks a NEW entry `+ new` instead of `? new`.
- **Screen readers: a figure tile's name keeps the figure and its unit apart.** The dashboard's
  figure tiles with a unit (the Overview's latest check and its React card, Coverage, History and
  Performance) read their figure and unit as one word, "Findings 1new · of 1" or
  "Compiled 5of 9 analysed": the two were drawn apart by a margin only. Every `StatGroup` value
  that a unit follows now ends in a space that is read but not drawn ("Findings 1 new · of 1"), on
  every UI adapter, a project's own included. Nothing on screen moves.

### Documentation

- **Quick starts and the first check.** The npm README and QUICKSTART say `manifest` reads
  Storybook's index.json (a running Storybook or the static build in `storybook.staticDir`), not
  only "the running Storybook". README, QUICKSTART and the npm README now say what the first
  `check --full` does: the report records every entry as new, while the check's summary line
  counts them as `changed` and prints them as `CHANGED <id>  new: no baseline yet`.
- **Architecture: the public surface.** `docs/architecture.md` lists the package's subpath exports,
  what runs for each and where its types come from, including the hand-written declarations in
  `src/public/`.
- **Releasing: tag after CI.** `docs/releasing.md` says to tag only once `main`'s `ci.yml` run on
  the release merge commit has finished green: the release's first job refuses a commit whose
  required checks have not all passed, and does not wait for running ones.

## 0.7.4 - 2026-11-02

The self-contained addon release. `storybook` becomes an optional peer of
`@pxsig/storybook-addon`, so resolving the addon on its own (a package procurement service, a
supply-chain scanner) no longer pulls in the newest Storybook and its bundlers: the addon's install
graph is the addon. `pxsig/workspace` and `pxsig/psig` gain TypeScript types, and the docs match
the Storybook 10 floor.

### Upgrading from 0.7.3

- **`@pxsig/storybook-addon`: `storybook` is an optional peer dependency.** Nothing, for a project that has Storybook. A setup that installed the addon on its own to get Storybook installs `storybook` itself: `npm install -D storybook`.

### Behaviour changes

- **`@pxsig/storybook-addon`: `storybook` is an optional peer dependency.** npm 7 and later
  installed the newest Storybook with the addon when the project had none, and with it Storybook's
  bundlers (esbuild, oxc-parser, oxc-resolver and their per-platform binaries); a supply-chain
  scanner or a package procurement service resolving the addon alone counted all of them. The
  addon has no dependencies of its own and runs inside the project's Storybook, so now installing
  it installs nothing else. The peer range is unchanged (`>=10`), and npm still reports a
  Storybook outside it.
  To update: nothing, for a project that has Storybook. A setup that installed the addon on its
  own to get Storybook installs `storybook` itself: `npm install -D storybook`.

### Added

- **TypeScript types for `pxsig/workspace` and `pxsig/psig`.** Both exports now carry a `types`
  condition, so a TypeScript project gets the resolver's and the `.psig` reader's signatures
  (`Project`, `Workspace`, `PsigHeader`, …) instead of `any`. A test compiles a consumer against
  the installed layout.

### Documentation

- **README:** the addon needs Storybook 10 or later (it said 9; npm refuses 9 with ERESOLVE). A
  script test now holds every page that names the addon's Storybook version to its peer floor.
  The quick start says `manifest` and `check` take a running Storybook or a static build in
  `storybook.staticDir`, and that `serve` prints the dashboard's link on Windows instead of
  opening it; QUICKSTART says the same of `--open`.
- **npm README, Network:** commands reach this workspace's dashboard server at `PXSIG_URL`, else
  the address `pxsig serve` recorded, else `server.port`; a server for another workspace is not
  used.
- **docs/migrating.md:** an "Upgrading to 0.6" section. **docs/architecture.md:** the browser and
  clipboard helpers, the addon's server check, and how pxsig checks its own dashboard.

## 0.7.3 - 2026-11-02

The leaner-package release. `playwright` becomes an optional peer dependency, so installing pxsig
no longer brings in the newest Playwright by itself; supply-chain scanners stop counting it as part
of pxsig. The package drops 34 files of pxsig's own CI that 0.7.2 shipped by mistake, and the npm
README lists every address pxsig connects to. One step when upgrading, for a project with no
Playwright of its own.

### Upgrading from 0.7.2

- **`playwright` is an optional peer dependency.** If the project has no `playwright` (or `@playwright/test`) of its own, add it: `npm install -D playwright`.

### Behaviour changes

- **`playwright` is an optional peer dependency.** npm 7 and later installed it automatically
  with pxsig; now it is installed only when the project asks for it, as the README's install step
  already does (`npm install -D pxsig playwright`). Supply-chain scanners no longer count the
  newest Playwright, and the Windows installer scripts it carries, as part of pxsig. A missing
  Playwright still stops a render with a setup error that names the install command.
  To update: if the project has no `playwright` (or `@playwright/test`) of its own, add it:
  `npm install -D playwright`.

### Fixed

- **The package no longer ships the dashboard's locked screen files.** 0.7.2 published
  `dashboard/fixtures/locked/` (34 files), which only pxsig's own CI reads.

### Documentation

- **README (npm): a Network section** lists every address pxsig listens on or connects to:
  loopback, your Storybook, the server named in `PXSIG_URL`, and the container image that
  `pxsig browser start` pulls. No telemetry, no update checks.

## 0.7.2 - 2026-11-01

The locked-behaviour release. What the owner has signed off on in pxsig's own dashboard now fails
CI when it changes by accident: each screen's look (approved baselines), its structure (the
accessibility tree), the position of its anchored controls, no accessibility or layout finding,
and the Storybook addon's panel in a browser. `pxsig dashboard check` renders in UTC and `en-US`,
so a time on a screen reads the same on every machine. The README has a new introduction and a
comparison with Chromatic. Nothing to do when upgrading.

### Upgrading from 0.7.1

- **Nothing to do:** `pxsig dashboard check` renders every screen in UTC and `en-US`.

### Behaviour changes

- **`pxsig dashboard check` renders every screen in UTC and `en-US`.** Its clock was already fixed;
  the time zone and locale were the machine's, so a screen showing a time read differently on a
  laptop and in CI. Now a time reads the same everywhere.
  To update: nothing to do; on a machine outside UTC, screenshots that show a time differ once
  from an earlier `--compare` run.

### Documentation

- **README:** a new introduction. pxsig is for design systems, component libraries and the
  applications built on them, each with its own baselines; a self-hosted alternative to hosted
  visual-testing services; the key features of the dashboard, the addon and the CLI. The engine
  moves to "How it works".
- **docs/comparison.md:** how pxsig compares with Chromatic, and `pxsig affected` with TurboSnap,
  as of November 2026.

## 0.7.1 - 2026-11-01

The consistent-dashboard release. `pxsig dashboard check` finds nothing on either build: the
inspector toolbar is one even row, with its sliders on one line; the plain adapter and the
fallbacks share one control height; and the plain adapter's two axe findings are fixed. A manifest
can now mark its entries as the dashboard's own screens (`source: dashboard-screens`), which the
pxsig repository checks against its own approved baselines on every pull request and before every
release. Nothing to do when upgrading.

### Upgrading from 0.7.0

- **Nothing to do:** `pxsig dashboard check` measures only an open modal dialog.

### Behaviour changes

- **`pxsig dashboard check` measures only an open modal dialog.** While a modal `<dialog>` is open,
  the layout findings leave out the page behind it, which is inert. The plain adapter's review
  session reported a button behind its dialog as covered by one inside it.
  To update: nothing to do; a check of an adapter whose dialog is a native modal can list fewer
  findings.

### Added

- **A manifest can say its entries are the dashboard's own screens.** `"source":
  "dashboard-screens"` at the top of a store's manifest (docs/spec.md, section 6) marks the pxsig
  dashboard's own screens, which the pxsig repository checks with `scripts/screens-check.mjs`
  against baselines in `packages/dashboard/.pxsig/`. For such a project nothing fetches a Storybook,
  its components are the dashboard's sections, the dashboard shows no Storybook link and no
  Re-check, and `pxsig check` refuses it with the command to run instead. A manifest without
  `source` is a story project, as before.

### Changed

- **The inspector's sliders sit on one line.** On the reference dashboard, Tolerance and the swipe,
  opacity and cell sliders show their label, track and value on one line at the toolbar's control
  height, instead of the label over the track, so the inspector toolbar is one even row.
- **The plain adapter and the fallbacks share one control height.** Buttons are 2rem, and 1.75rem
  in a `sm` toolbar; selects, search fields, segmented choices and the fallback slider are 1.75rem.
  The fallback `Toolbar` sets `data-size` on its root, for a stylesheet that sizes an adapter's own
  controls from it.

### Fixed

- **Two accessibility findings on the plain adapter.** The chart table's corner is a cell, not an
  empty column header (axe `empty-table-header`), and the Coverage tab's figures are a region named
  "Coverage summary", apart from the Coverage banner (axe `landmark-unique`).
- **A switch and its text are one control.** In the inspector toolbar each switch's label carries
  `data-control`, so `pxsig dashboard check` measures it at the toolbar's height rather than the
  switch alone.
- **The inspector's pixel hint keeps its full text.** "Hover over the image to read pixel values."
  and the cell and tile under the pointer stay on one line so the row keeps its height; where a
  narrow panel or a wider font cuts them, a `title` holds the whole line.

### Documentation

- **docs/ui/build-adapter.md:** a slider in a toolbar is one line with `data-control`; a control
  made of parts is measured as its outermost `data-control`; the page behind a modal dialog is not
  measured.
- **docs/releasing.md, "pxsig's own baselines":** how the dashboard's screens are checked,
  reviewed and approved.

## 0.7.0 - 2026-10-31

The trust-the-approval release. The dashboard decides one entry at a time: Approve story is off
by default, Reject and Approve keep their place, and the top bar says whether the page can approve
(`Live · Read only` or `Live · Can approve`), with the dashboard link's timing said in full and 5
minutes to access it. A client uses only its own workspace's server, so a check is never queued on
another checkout's. Nothing the server answers carries an absolute path. `pxsig dashboard check`
measures each screen's layout and compares screens between builds, and the dashboard names the
application under review (`pxsig • <scope>`). Read **Upgrading from 0.6.0** first: an unknown
flag and a bad number are now errors, the peer ranges start at Playwright 1.58 and Storybook 10,
two HTTP fields change, and `pxsig/workspace` exports only the documented resolver
([migrating.md](docs/migrating.md#upgrading-to-07) groups the steps by who acts).

### Upgrading from 0.6.0

- **`pxsig/workspace` exports only the documented resolver.** Code that imported one of the 27 reads what it needs from the project `openProject()` returns (its resolved config and store paths) or from `pxsig config --json`, or opens an issue naming what it needs.
- **`pxsig/dashboard` is types only at run time.** Import it with `import type` only.
- **The dashboard shows no path.** A client that read `approving.cwd` reads `approving.folder` (the folder's name only).
- **A number flag with a bad value is an error: `pxsig` exits 2 and runs nothing.** A script that passes such a value now fails; pass a number in the range, or leave the flag out.
- **The peer ranges start at the versions CI tests: `playwright >=1.58` (was `>=1.40`) and, for `@pxsig/storybook-addon`, `storybook >=10` (was `>=9`).** Move to Playwright 1.58 or later and Storybook 10, or keep the older version and accept the warning (`--legacy-peer-deps` on npm); older versions are untested.
- **`pxsig dashboard build` with no adapter configured now builds the plain adapter.** For the reference look, pass `--ui hydrotik` or set `PXSIG_DS_SOURCE`.
- **`GET /__pxsig/projects` no longer sends the workspace's absolute path.** A script that read `workspace` from this answer runs `pxsig projects --json` instead, which computes the path in its own process.
- **One entry, one decision: Approve story is off by default.** Approve each entry on its own; a client of `POST /__pxsig/approve-story` handles the 403, or the project sets `approvals.byStory: true` in `pxsig.config.json` to bring it back.
- **The CLI, the MCP server and the Storybook addon use only their own workspace's server.** Start `pxsig serve` in each workspace that uses one (and restart a server from 0.6.0 so it names its workspace), or set `PXSIG_URL` to the server meant.
- **An unknown flag is an error: `pxsig` exits 2 and runs nothing.** A script or CI step that passes a misspelled or retired flag now fails; correct the flag the message names, or remove it.
- **The a11y pass uses pxsig's own axe-core, not the project's.** Nothing to do; to choose the axe version, pin pxsig.
- **The render environment records the axe-core version.** Nothing to do; to leave the field out of comparisons, set `env.ignore: ["axe"]`.
- **`pxsig doctor` before a manifest exists prints a setup preflight.** A script that matched the error on stderr reads it from stdout now, or uses `--json` (`error`).
- **React is declared as an optional peer (`react >=19`).** Use React 19 with `pxsig/diff-viewer` and `pxsig dashboard build`, or accept the warning.
- **`pxsig init` records the package's Storybook folders.** Check the config `init` writes; to keep a key out, remove it there, or pass the flag with the path you want.
- **`pxsig manifest` names the Storybook it read and warns about a project it does not match.** Nothing to do; when a warning appears, set `storybook.url` (or `storybook.configDir`, `srcRoot`) in `pxsig.config.json`.
- **Nothing to do:** `check` no longer retries an entry with no baseline yet; `pxsig dashboard check` records a screen whose layout never held still; `pxsig dashboard check` records a page load it retried; The dashboard link has 5 minutes to be accessed, up from 2.

### Breaking changes

- **`pxsig/workspace` exports only the documented resolver.** The export is now
  `src/public/workspace.mjs` with five names: `openProject`, `findWorkspace`, `pickProject`,
  `loadProject` and `SetupError`, the functions the README describes as the resolver. The other 27
  names it used to carry (`DEFAULTS`, `CONFIG_FILE`, `WORKSPACE_FILE`, `PXSIG_VERSION`, `expand`,
  `flagLayer`, `setFlagLayer`, `merge`, `provenance`, `resolveModes`, `missingProjects`,
  `satisfies`, `unlistedConfigs`, `workspaceProblems`, `engineProblems`, `engineVersion`,
  `imageProblems`, `parseImageTag`, `componentOfImport`, `entryConfig`, `runManifest`,
  `writeRunManifest`, `browserFile`, `resolvePeer`, `rustBinary`, `serverFile`, `serverUrlFor`) were
  never documented and were pxsig's own internals; nothing in the Storybook addon or the examples
  imported them through the package.
  To update: code that imported one of the 27 reads what it needs from the project
  `openProject()` returns (its resolved config and store paths) or from `pxsig config --json`, or
  opens an issue naming what it needs.
- **`pxsig/dashboard` is types only at run time.** Its `types` condition still points at the UI
  contract, so `import type * as C from 'pxsig/dashboard'` is unchanged. Loading it in Node used to
  fail with a syntax error from the `.ts` source; it now throws `pxsig/dashboard is types only`.
  To update: import it with `import type` only.
- **The dashboard shows no path.** The read-only note and the Read only badge's hint named the
  workspace by its full path (`cd "/Users/<name>/…" && …`), which puts the user's name on screen
  and in every screenshot. They now name the folder by its own name ("in the uat-example folder,
  where pxsig serve runs") and show the command alone; the copy button copies the command.
  `GET /__pxsig/status`'s `approving` answers `folder` instead of `cwd`. When pxsig is not installed
  in the workspace, the command is `pxsig serve --link` (a global install) instead of `node` and
  the path to pxsig's own file.
  To update: a client that read `approving.cwd` reads `approving.folder` (the folder's name only).
- **A number flag with a bad value is an error: `pxsig` exits 2 and runs nothing.** A value that
  was not a number was read as the default, so `pxsig serve --port notaport` served on 6070 and
  `pxsig list --limit 0` showed 30 rows, without a word. Now every `<n>` flag takes a whole number
  (`--retries`, `--settle-ms` and `--min-cell-px` from 0, the others from 1; a port up to 65535)
  and a bad one is named: `pxsig: --port takes a whole number from 1 to 65535 (got "notaport")`.
  To update: a script that passes such a value now fails; pass a number in the range, or leave the
  flag out.
- **The peer ranges start at the versions CI tests: `playwright >=1.58` (was `>=1.40`) and, for
  `@pxsig/storybook-addon`, `storybook >=10` (was `>=9`).** Playwright 1.58.2 is the oldest
  version CI runs pxsig with (the container image), and the examples test Storybook 10 only.
  Nothing changes at run time: pxsig does not check either version. A project that pins an older
  version sees the install report a peer conflict: pnpm and Yarn warn; npm 7 and later stops with
  `ERESOLVE` unless run with `--legacy-peer-deps`.
  To update: move to Playwright 1.58 or later and Storybook 10, or keep the older version and
  accept the warning (`--legacy-peer-deps` on npm); older versions are untested.
- **`pxsig dashboard build` with no adapter configured now builds the plain adapter.** It used to
  pick the `hydrotik` reference adapter, which needs a checkout of a design system that is not
  public, so the build failed everywhere but on the maintainer's machine. The order is now `--ui`,
  `PXSIG_UI_ADAPTER`, `dashboard.ui` in `pxsig.config.json`, `hydrotik` when `PXSIG_DS_SOURCE` is
  set, then `plain`; the build prints which rule picked the adapter. The prebuilt dashboard in the
  npm package is unaffected.
  To update: for the reference look, pass `--ui hydrotik` or set `PXSIG_DS_SOURCE`.
- **`GET /__pxsig/projects` no longer sends the workspace's absolute path.** Its `workspace` field
  (the path, which contains the user's name) is replaced by `workspaceId`, the same hash of the path
  `GET /__pxsig/status` answers. Each project's `root` stays relative to the workspace; a project on
  another drive (Windows) is named by its folder alone.
  To update: a script that read `workspace` from this answer runs `pxsig projects --json` instead,
  which computes the path in its own process.
- **One entry, one decision: Approve story is off by default.** The inspector no longer offers
  **Approve story** (every waiting mode and state of a story in one click), and the server refuses
  `POST /__pxsig/approve-story` with 403, so each entry is approved after a person has looked at it.
  To update: approve each entry on its own; a client of `POST /__pxsig/approve-story` handles the
  403, or the project sets `approvals.byStory: true` in `pxsig.config.json` to bring it back.
- **The CLI, the MCP server and the Storybook addon use only their own workspace's server.** Every
  `pxsig serve` tries port 6070 first, so with no server running for a workspace, its commands
  reached whichever workspace's server held the port (another checkout or worktree with the same
  project name got its checks queued there). `GET /__pxsig/status` now names the workspace it serves
  (`workspaceId`, a hash of its path, not the path), and a client uses a server only when the id is
  its own. Another workspace's server counts as not running: `pxsig check` runs in this workspace
  instead and says why, `pxsig status` shows the server as down with the reason, `pxsig serve
  --link` and `pxsig approve apply` stop. A server from pxsig 0.6 or earlier names no workspace and
  is used only at the address this workspace's `server.json` (or the addon's `server` option)
  records. `PXSIG_URL` still picks a server: a mismatch there is one warning line.
  To update: start `pxsig serve` in each workspace that uses one (and restart a server from 0.6.0
  so it names its workspace), or set `PXSIG_URL` to the server meant.
- **An unknown flag is an error: `pxsig` exits 2 and runs nothing.** Until now a misspelled flag
  printed a warning and the command ran without it, so `pxsig check --ful` ran the quick check and
  `pxsig init --nmae web` wrote a config with the default name. The message is the same, with the
  nearest known flag (`pxsig: unknown flag --ful (did you mean --full?)`). `pxsig cat` is
  unchanged (the engine checks its flags).
  To update: a script or CI step that passes a misspelled or retired flag now fails; correct the
  flag the message names, or remove it.

### Behaviour changes

- **The a11y pass uses pxsig's own axe-core, not the project's.** A project (or workspace root)
  with its own `axe-core` used to override the version pxsig declares, so a11y results could change
  when an unrelated tool bumped it. pxsig now resolves `axe-core` from its own install first, and
  falls back to the project's only when its own cannot be found. New axe violations after
  upgrading come from that version change, not the stories.
  To update: nothing to do; to choose the axe version, pin pxsig.
- **The render environment records the axe-core version** as `axe` (a minor field), in each
  `.psig` header and in `check.json`; `pxsig dashboard check` writes it to `report.json`. A
  baseline written before this compares as `compatible` with `envDiff: ["axe"]`, never as a
  mismatch, and its `id` does not change.
  To update: nothing to do; to leave the field out of comparisons, set `env.ignore: ["axe"]`.
- **`check` no longer retries an entry with no baseline yet.** A NEW entry has nothing to compare
  with, so a fresh render could not pass; it was re-rendered `--retries` times and the retry lines
  counted it. A first `check --full` on a new project is faster (6.6 s → 2.5 s on 12 entries).
  To update: nothing to do; the entry is still NEW and fails the check until it is approved.
- **`pxsig dashboard check` records a screen whose layout never held still.** Such a screen gets
  `"settled": false` in `report.json` and is listed under "Still moving" in `summary.md`. The
  field is absent for every other screen, so existing readers see no change. A screen listed there
  has an animation or a resize that runs longer than 2 s.
  To update: nothing to do; a reader of `report.json` may treat a missing `settled` as `true`.
- **`pxsig dashboard check` records a page load it retried.** Such a screen gets
  `"retried": "ERR_NO_BUFFER_SPACE"` in `report.json` and is listed under "Retried" in
  `summary.md`. The field is absent for every other screen, so existing readers see no change. A
  screen listed there loaded on the second try.
  To update: nothing to do.
- **`pxsig doctor` before a manifest exists prints a setup preflight.** It used to print
  `no readable manifest at …` twice and stop. It now lists the engine binary and its version, the
  Playwright package that resolves and its version, whether Playwright's Chromium is present (a
  file check; no browser starts), the configured Storybook URL and `staticDir` (nothing is
  fetched), and the assistant marker; then the error once and `pxsig manifest` as the next step.
  The exit stays 2. `--json` gives `{ error, preflight, next }`, and the MCP tool `pxsig_doctor`
  adds the same `{ preflight, next }` after its error.
  To update: a script that matched the error on stderr reads it from stdout now, or uses
  `--json` (`error`).
- **React is declared as an optional peer (`react >=19`).** `pxsig/diff-viewer` and
  `pxsig dashboard build` use the project's React; the dashboard's UI contract passes `ref` as a
  prop, which needs React 19. Package managers now warn when a project has an older React
  installed; projects without React are unaffected.
  To update: use React 19 with `pxsig/diff-viewer` and `pxsig dashboard build`, or accept the
  warning.
- **`pxsig init` records the package's Storybook folders.** A new `pxsig.config.json` gets
  `storybook.configDir: ".storybook"` when the folder has `.storybook/`, and
  `storybook.staticDir: "storybook-static"` when it has a `storybook-static/` folder; init lists
  what it recorded. A flag for the same key wins, and an existing config is never edited.
  To update: check the config `init` writes; to keep a key out, remove it there, or pass the flag
  with the path you want.
- **The dashboard link has 5 minutes to be accessed, up from 2.** The time is only to open the link;
  once opened, that browser can approve until `pxsig serve` stops or the browser closes. Every
  message now says so in those words ("5 minutes to access this link").
  To update: nothing to do; a script that matched the old wording ("within two minutes") matches
  the new one.
- **`pxsig manifest` names the Storybook it read and warns about a project it does not match.**
  The heading reads `from <storybook.url>/index.json` (or `from <staticDir> (served at …)`), and
  `--json` adds `source: { url, staticDir }` and `warnings`. A warning is printed when `srcRoot`
  does not exist or when none of the index's stories is under the project, which is what another
  package's Storybook on the same port looks like; the exit code is unchanged. The
  "no stories in srcRoot" error now also names the index it read.
  To update: nothing to do; when a warning appears, set `storybook.url` (or
  `storybook.configDir`, `srcRoot`) in `pxsig.config.json`.

### Added

- **The prebuilt dashboard records how it was built.** `dist/dashboard/BUILD.json` in the `pxsig`
  package names the UI adapter, the design-system commit (and whether its checkout had changes),
  the lockfile hashes, the Node version, the build time and the third-party packages compiled
  into the bundle with their versions and licences. The release's `pxsig-npm.cdx.json` now lists
  those packages too. Nothing to do; nothing reads the file at run time.
- **`pxsig dashboard check --compare <dir>`** compares each screen with the same screen of an
  earlier check's output (its `--out`), using the engine and the gates stories get. Changed, new
  and gone screens are listed in `summary.md` and `report.json` (`compare` per screen: status,
  SSIM, changed cells), and the gallery shows the earlier screenshot and the changed pixels beside
  each changed screen, with a "changed screens only" filter. Advisory: a change never fails the
  check. Use it to see what an adapter or design-system change moves.
- **`pxsig dashboard check` measures each screen's layout.** After a screen renders it records
  layout findings beside axe: the page scrolling sideways at 1280 or 900 px wide, content cut off
  by `overflow: hidden` (truncated text passes when a `title` or `aria-label` holds it), controls
  in one toolbar line that differ in height or bottom edge, text or controls within 2px of a drawn
  frame, and controls drawn over each other. They are in `report.json` (`layout`, and
  `summary.withLayout`), `summary.md` and the gallery. Advisory; `--strict` fails on them as it
  does on axe. An element opts out with `data-layout-allow="<reason>"`.
- **The dashboard names the application under review: `pxsig • <scope>`**, in the top bar and the
  browser tab, so one workspace's dashboard is never taken for another's. A new `label` in
  `pxsig.workspace.json` names the whole workspace (`"label": "hydrotik ds"` reads
  `pxsig • hydrotik ds`); without it the project's `label`, else its name, as before. The dashboard
  data gains `scope` (additive); `pxsig config` prints the title. See
  "The dashboard title" in `docs/configuration.md`.
- **`pxsig init --storybook-static <dir>`** writes `storybook.staticDir`: a Storybook build that
  `manifest`, `check` and the server serve themselves when nothing answers at `storybook.url`, so
  pxsig works without a running Storybook. The `pxsig init` section of `docs/cli.md` has a
  three-line quick start.
- **Every published package carries the MIT licence file.** `pxsig`, each `@pxsig/cli-*` package
  and `@pxsig/storybook-addon` now hold `LICENSE` at their root, so a licence scanner reading the
  installed packages finds it. The licence itself is unchanged. Nothing to do.
- **`pxsig serve --link --copy`** also copies the new link to the clipboard and says so (`pbcopy` on
  macOS; `wl-copy`, else `xclip`, on Linux; not on Windows, where pxsig starts no shell). Opt-in:
  any program on the computer can read the clipboard, while the printed link reaches only the person
  at the terminal. Refused, like `--link`, without a person at a terminal.
- **`pxsig serve --link --open`.** Opens the new dashboard link in the default browser as well as
  printing it, so a person at a terminal does not copy it by hand: on macOS an open Chrome tab on
  the dashboard is reused, else `open`; on Linux `xdg-open`; on Windows nothing is started and the
  link is only printed. Refused like `--link` outside a person's terminal (exit 3). `pxsig serve
  --open` without `--link` is a usage error (exit 2): `pxsig serve` already opens a tab unless
  `--no-open`.
- **A built-in `plain` UI adapter** (`dashboard/src/ui/adapters/plain/`): the dashboard on semantic
  HTML and one stylesheet, by name with `--ui plain`. It is the same adapter as
  `examples/custom-ui/pxsig-ui`, which stays as the example of a project's own adapter.
- **The top bar says whether this page can approve.** Beside the connection badge: `Live · Read
  only` (the page holds no dashboard link), `Live · Can approve` (it opened one), or `Static report
  · Read only`; Offline is unchanged. The hint on `Read only` names the command for a new link, in
  the folder the server serves (`pnpm exec pxsig serve --link`, `yarn pxsig …`, `npx pxsig …`, or
  `pxsig serve --link`).
- **The inspector says Read only before any click.** Without the dashboard link, a note under the
  header gives the command with a copy button, and Reject, Approve and Undo stay in place,
  disabled, with the reason as their title. `GET /__pxsig/status` answers `approving`: `allowed`
  (whether the request carries the link's session; never the session itself), `folder` (the
  folder's name only) and `command`.
- **`workspaceId` in `GET /__pxsig/status`** (`docs/server.md`, "Reading").

### Changed

- **`pxsig doctor` prints machine paths relative to the home folder.** The Settings and approval
  guard rows show `~/…` (on Windows `%LOCALAPPDATA%\…` or `%USERPROFILE%\…`), so pasted output
  carries no user name; `--json` keeps the absolute paths. The `Token files` row is now
  `Approval guard files`, and a missing `settings.json` reads `(not used in this version)`, since
  no command writes it yet.
- **"No report" names the next step for each surface.** The CLI names `pxsig check --full`; the MCP
  tools name `pxsig_check` with `all: true`. Without a manifest both name
  `pxsig manifest` first.
- **A missing peer dependency names the package manager's command.** `cannot find "playwright"`
  now gives `pnpm add -D`, `yarn add -D`, `bun add -d` or `npm install -D`, by the lockfile in
  the project or the workspace root (a file check; npm when there is none), and names the package
  rather than the file asked for.
- **A program pxsig may not start, or that a policy blocked, points at `pxsig help platforms`**,
  which ships in the package, instead of `docs/platforms.md`, which does not.
- **The instruction for the assistant mentions the dashboard adapter only when one is set.**
  `pxsig setup` adds "To build pxsig's dashboard on our design system, …" only when a project's
  `pxsig.config.json` sets `dashboard.ui`; otherwise the instruction is the approval rule alone.
- **The top-level help lists every command and topic, and names no internal files.** `pxsig help`
  and `pxsig --help` are built from the same source as `pxsig help <command>`: every command and
  subcommand with its summary and usage (`dashboard check`, `init --label`, `serve --link` and
  `doctor --repair --only log-torn` included), `pxsig version`, the commands that need a person
  at a terminal, and the topics. Terminal, Markdown and `--json` output follow the
  chosen format like any other help page. `pxsig help topics` lists the topics with their titles.
- **One list of the commands that need a person.** `pxsig help exit-codes` now names `doctor
  --repair --only log-torn --apply`, and `pxsig help serve` lists exit 3 for `--link`, like the
  other pages.
- **The title's separator is `•`** (`pxsig • demo`, was `pxsig · demo`). A project's `label` still
  names it in the project switcher.
- **`pxsig serve` says when it could not open a browser.** A missing or failing `xdg-open` or
  `open` at start printed nothing; it now prints one line saying to open the link above.
- **The Linux platform packages declare `libc: ["glibc"]`.** `@pxsig/cli-linux-x64` and
  `@pxsig/cli-linux-arm64` hold glibc builds (`*-unknown-linux-gnu`), which do not run on a musl
  host such as Alpine. npm and pnpm now skip them there instead of installing a binary that fails
  to start, and pxsig reports the engine binary as missing. On a musl host, set `PXSIG_BIN` to a
  pxsig binary built for it, or run pxsig in the container image (Ubuntu, glibc).
- **The `approvals.level: "strict"` error no longer cites "decision 78"**, a number from a design
  document that is not in the repository. The message is otherwise the same.
- **The dashboard link's timing is said in full everywhere.** The time limit is only to open the
  link, which works once; once open, that browser can approve with no time limit until `pxsig
  serve` stops or the browser closes. Reworded in `pxsig serve`'s start-up line, `pxsig serve
  --link`, the refusal of a used or late link, the dashboard's notes, `pxsig help serve`, and
  docs/cli.md, server.md and troubleshooting.md.

### Fixed

- **`pxsig dashboard check` screenshots of the inspector are taken after its diff is drawn.** The
  screenshot used to be taken as soon as the screen's landmark appeared, while the inspector was
  still loading, analysing and fitting its images, so two runs on the same build could differ on
  the 7 inspector and embed screens. The inspector now marks its stage `aria-busy` until it has
  settled, and `dashboard check` waits for that (up to its usual 10 s), then for every image to
  decode. Nothing visible changes; a screen reader also learns that the stage is still loading.
- **`pxsig dashboard check` waits for the layout to hold still before each screenshot.** A chart
  that resizes a moment after it first draws (a debounced resize observer, as in Recharts) was
  captured at its first size. The screenshot now waits until no element has moved for 6 frames
  (about 100 ms), for at most 2 s. The whole check takes about the same time.
- **`pxsig dashboard check` no longer fails a screen when Windows runs out of socket buffers.**
  With several screens loading at once, Windows could refuse a page load with
  `net::ERR_NO_BUFFER_SPACE`, and the screen failed although nothing was wrong with it. That
  load is now retried once, after 500 ms. Any other error, or the same error twice, still fails
  the screen.
- **`pxsig check` says when it could not report integrity.** Its last line is the project's
  integrity from `pxsig doctor`; when the doctor failed (a report it could not read, a ledger it
  could not write) the line was left out without a word. It now reads
  `integrity: unavailable (<reason>)`, and `--json` adds `integrityUnavailable: "<reason>"` next to
  `integrity: null`. The exit code is unchanged.
- **A JSON file saved with a byte order mark is read.** Windows Notepad (and PowerShell's
  `Out-File -Encoding utf8` in Windows PowerShell 5) start a UTF-8 file with a byte order mark, and
  pxsig failed on such a `pxsig.config.json` or `pxsig.workspace.json` with "is not valid JSON".
  pxsig now skips the mark in every JSON file it reads. A file saved as UTF-16 (Notepad's
  "Unicode", Windows PowerShell's `>` redirect) is refused with a message naming the file and its
  encoding (`<path> is UTF-16 LE; save it as UTF-8`). Nothing to do.
- **The READMEs on npm link to the documents of the version installed.** pxsig's README linked to
  the docs on `main`, which can describe features a published version does not have, and the
  Storybook addon's README and the dashboard README pxsig ships linked to `../../docs/…`, which
  leads nowhere outside the repository. The release now rewrites both kinds to
  `github.com/hydrotik/pxsig/blob/v<version>/…` when it packs, and fails a tarball that still has
  one. The repository's files are unchanged.
- **The inspector's Reject and Approve keep their place.** They end the review group at its right
  edge, with labels that no longer change width: Undo, Approve story (when on), Re-check and the
  new-violations note sit to their left, and the header holds one height whether or not the story
  has other modes. "Approve · accepts N new a11y violations" becomes the note "Approving accepts N
  new a11y violations" beside an unchanged Approve; in an accessibility session, "Accept N new"
  becomes "Accept violations" beside "N new violations". The Storybook panel's Details switch moves
  left of the buttons for the same reason.
- **`pxsig approve undo` and the dashboard's undo no longer revert a later approval.** Undoing a
  batch restored its old baseline even when the entry had been approved again in a later batch,
  so the later approval was reverted without a word (the undo was logged, the later approval's
  baseline was gone). Such an entry is now refused with "approved again in batch <batch> after
  this one: undo that batch first", and nothing is written for it. A baseline written outside the
  approval trail is restored as before (`approve verify` reports those).

### Security

- **No absolute path in what the dashboard reads.** A test fetches every answer the dashboard reads
  (status, projects, data, integrity, the event stream, the page) after a check and fails on the
  workspace's path or the home folder.
- **No absolute path in the server's project list.** Any program on the machine can read
  `GET /__pxsig/projects`; it now carries no part of the user's home folder.
- **A release fails on a known advisory in anything it ships.** The release scans its SBOMs (the
  npm install tree, the packages the dashboard bundle inlines, and the engine's crates) with a
  pinned osv-scanner, so a package that only the dashboard bundle contains, which no `npm audit`
  sees, is checked too. A dashboard attached to the GitHub release must now carry the `BUILD.json`
  its build writes, naming its adapter and design-system commit; one without it fails the release
  instead of shipping with a warning.

### Documentation

- The npm README names the platform packages as installed with pxsig, adds the first-run note
  (the first `check --full` exits 1; how to approve), lists the offline `pxsig help` topics and
  links the docs by absolute URL, so the links work inside `node_modules`. README: "no sign-in"
  in place of "no token".
- **The README lists every export.** `pxsig/diff-viewer` is TypeScript source for a bundler that
  compiles TypeScript and JSX (such as the Vite build `pxsig dashboard build` runs), not for Node.
- **The dashboard's Help page opens with how approving works.** A first section, "Approving From
  the Dashboard", explains the dashboard link and its ticket (`pxsig serve`, `pxsig serve --link`,
  `--open`, the opt-in `--copy`), its timing (5 minutes to access the link; once opened, no time
  limit until the server stops or the browser closes), why decisions need it, and the top bar's
  badges: `Live`, `Static report`, `Offline`, `Can approve`, `Read only`, and the title.
- **`QUICKSTART.md`** in the repository root: install, first check, the dashboard and its link,
  reviewing one entry at a time, and CI, linked from the README.

## 0.6.0 - 2026-10-28

The deployed-Storybook and hardening release. A Storybook deployed to a shared environment shows
each story's committed baseline and history from a read-only snapshot (`pxsig snapshot`), and its
panel no longer tries to reach a server on each viewer's computer. Bad input that used to crash a
command (a story parameter of the wrong type, an approval plan that names a removed entry, a
broken lock file, a malformed engine or MCP line) is now refused with a message that names it.
The engine moves to `png` 0.18 with pixel-identical decoding, and the prebuilt dashboard is built
with Vite 8; `pxsig dashboard build` works on Vite 6, 7 and 8. Read **Behaviour changes** first:
`storybook build` writes the snapshot, `pxsig manifest` checks `parameters.pxsig`, and `pxsig stale`
fails when too many files were edited to trace. An unknown flag still prints a warning, as in
0.5.1: making it an error is not part of this release.

### Behaviour changes

- **The Storybook panel connects only on a Storybook served from this computer.** On any other
  address (a Storybook deployed to dev, UAT or pre-prod) it no longer polls `127.0.0.1:6070` on
  each viewer's computer, which could never connect there and could make the browser ask about
  local network access; it shows the read-only snapshot below, or says there is none. A
  `pxsig-server` key in `localStorage` still forces the live panel.
- **`storybook build` with the addon writes `pxsig-snapshot.json` into the build** and takes a
  few seconds longer. Option `snapshot: false` leaves it out. It never fails a build.
- **`pxsig manifest` checks each story's `parameters.pxsig`.** A key with a value of the wrong
  type (`grid: '96'`, `ignore: '.live'`, `addModes: 7`, a state with no `name`) is a setup error
  (exit 2) that names the story and the key, as a bad value in `pxsig.config.json` is. Before, it
  crashed the command with a TypeError or went into the manifest as written. A repair that
  registers the story reports the same error. Fix the parameter the message names.
- **`pxsig stale` fails when too many files were edited to trace.** Above the number of edited
  files it traces one by one, it used to print "Every result is newer than the edits that can
  change it." and exit 0. It now says how many source files were edited since the oldest verdict,
  names `pxsig check --all`, and exits 1 (`advisoryExit` on warn), as for stale verdicts.
- **`pxsig list` and `pxsig a11y` refuse a flag given without its value.** A bare `--component`,
  `--mode` or `--state` used to stop with "toLowerCase is not a function" or match nothing. It now
  exits 2 with "usage: --component needs a value" (naming the flag).

### Added

- **`pxsig snapshot`**: a read-only summary of the committed store for a deployed Storybook: each
  entry's baseline, last change (date, pull request, commit, colour or shape, reason), render
  environment and accepted axe rules, and each story's history. It reads the store and git only,
  and never carries who approved, how, file paths or images. In a shallow clone it shows no pull
  request rather than a wrong one.
- **A deployed Storybook's panel shows that snapshot** for the current story, matched to the
  commit the Storybook was built from.

### Changed

- **The engine reads and writes PNG with `png` 0.18** (was 0.17). Decoding is pixel-identical (checked
  on 1,741 images: every render, diff and heat image in a real store, and every colour type and bit
  depth), so signatures, comparisons and verdicts do not change. PNG files the engine writes from
  now on (a trimmed render, a diff image) hold the same pixels but compress to different bytes.
- **The prebuilt dashboard is built with Vite 8.** The bundle in the `pxsig` package
  (`dist/dashboard`) now comes from Vite 8 (Rolldown) instead of Vite 6. It has the same features
  and renders the same screens; it still runs as a classic script, so a static report opens from
  disk.
- **`pxsig dashboard build` works on Vite 6, 7 and 8.** It uses the project's own Vite as before.
  On Vite 8 the build no longer warns about `inlineDynamicImports`, and `PXSIG_DASHBOARD_MINIFY=1`
  uses that Vite's own minifier (Oxc on 8, esbuild before).

### Fixed

- **`pxsig serve` clears a project's load error once its manifest loads again.** The project list
  (`GET /__pxsig/projects`, the dashboard) kept showing the old error after a later reload worked.
- **`pxsig serve` skips an engine output line that is not a JSON object.** A `null` line, a number
  or text that is not JSON used to stop the server (and, in the affected-files lookup, leave the
  request waiting forever); such a line is now ignored and the next answer is read as usual.
- **The workspace schema describes `defaults` paths correctly.** Its description said a path in
  `defaults` resolves against each project's folder; pxsig resolves it against the workspace root,
  as `docs/configuration.md` says. Editors that show the schema now say the workspace root.
- **`pxsig approve apply` refuses a plan with an entry the manifest no longer has.** It used to
  stop with "Cannot read properties of undefined". It now refuses the whole plan before writing
  anything: "<n> planned entries are no longer in the manifest: <ids>: plan again" (exit 2).
- **A project folder in `pxsig.workspace.json` that is not a string** is a setup error naming the
  file and the project, instead of Node's "The "paths[1]" argument must be of type string".
- **A command whose lock file became unreadable** says "lock taken over by an unreadable lock file
  (<path>)" instead of "`pxsig undefined` (pid undefined, since undefined)".
- **`GET /__pxsig/integrity?project=<p>&story=<id>`** answers with the project asked about when
  two projects share the story, not the first of them.
- **`pxsig serve`: a check queued while the manifest became unreadable** reports "the manifest did
  not load — <why>" instead of "Storybook is not reachable".
- **A Storybook index whose `entries` is null** is reported as a broken index instead of throwing.
- **`pxsig serve`: an engine reply with neither a result nor an error** fails that request instead
  of an uncaught exception.
- **`pxsig help approvals.identity` and `pxsig help approvals.level`** print their pages instead of
  "entry.values.join is not a function".
- **`pxsig help check ''`** prints the `check` page; an empty subcommand word is ignored.
- **`pxsig entry <id>`** shows the review decision (approved, rejected) instead of always `none`.
- **`pxsig affected`** notes the remote URLs it does not follow when a changed file imports one.
- **The MCP server answers a line that is not a JSON-RPC object** (`null`, a number, a string, an
  array) with the Invalid Request error (-32600) and keeps serving; `null` used to stop it.

### Documentation

- **`docs/team.md`: how pxsig works across a team.** What is shared and what stays on each
  machine, the workflow from check to merge, where pxsig runs in each environment, and why.
- **Which browser renders.** `docs/platforms.md` and `pxsig help platforms` now say what pxsig
  has always done: when Playwright's Chromium is missing, it launches the installed Google Chrome,
  then Microsoft Edge, and the channel is part of the render environment. A test ties both pages
  to the code's list.
- **Troubleshooting.** `docs/troubleshooting.md` and a new `pxsig help troubleshooting` topic: one
  entry per error pxsig prints (Storybook not reachable, no manifest, no Chromium, a different
  Storybook on the port, a locked store, `needs-dashboard-link`, a program blocked by policy, a
  JSON file with a byte order mark), each with its cause and fix. A test checks that every quoted
  error text is in the code.
- **Architecture.** `docs/architecture.md` lists the modules added since 0.4: the render
  environment, warn mode, SARIF, the browser container, `pxsig dashboard check`, the addon's
  snapshot view and the JSDoc types.
- **Contributing.** `CONTRIBUTING.md` covers installing Playwright's Chromium (the tests that
  render skip without it), running each suite, changelog fragments and `Changelog: none`, why CI
  job names never change, and how a dependency advisory is handled. The repository pins Node.js
  in `.nvmrc` and declares `rust-version` in `Cargo.toml`; `pnpm test` at the root runs every
  suite.
- `docs/ui/build-adapter.md` names the Vite versions `pxsig dashboard build` supports, and the
  Node.js version Vite 8 needs.

## 0.5.1 - 2026-10-27

The Windows and review release. The Windows engine no longer needs the Visual C++ Redistributable,
so it starts on a managed machine that has only Windows and Node. The dashboard title can carry a
project label (`pxsig · Hydrotik`), the versions show on hover, and every dashboard screen passes
axe. `pxsig setup vscode` names the assistant directly, `pxsig --version` prints the versions, and
a misspelled flag is reported instead of silently ignored. The repository gains lint, format and
pinned-toolchain gates. Read **Behaviour changes** first: the package needs Node 22, an unknown flag
prints a warning on stderr (the exit code is unchanged), and `--version` no longer runs `status`.

### Behaviour changes

- **The report's modes moved in the dashboard's top bar.** The `dark · light` badge sits at the end
  of the bar beside the connection badge (Live, Offline or Static report) instead of beside the
  title. It still hides on a narrow window. Layout only: nothing else in the bar moves.
- **`engines.node` is `>=22`** for `pxsig` and `@pxsig/storybook-addon` (was `>=20` for `pxsig`).
  Node 20 reached end of life in April 2026 and was never tested; CI runs Node 22. npm prints an
  `EBADENGINE` warning on Node 20, and refuses the install only with `engine-strict`.
- **An unknown or misspelled flag prints a warning** on stderr, with the closest known flag and,
  when it took the next word as its value, that word: `pxsig: unknown flag --nmae, ignored (did you
  mean --name?); it took "foo" as its value`. The command runs as before and the exit code is
  unchanged; 0.6.0 is planned to make it an error. `pxsig cat` passes its flags to the engine and
  is not checked.
- **`pxsig --version` prints the versions** (`pxsig 0.5.1 (engine 0.5.1, UI contract 1.1.0)`;
  `--json` as data) and exits 0. It used to run `status`.

### Added

- **`label` in `pxsig.config.json`**: the dashboard title after "pxsig ·", for example
  `"label": "Hydrotik"`. 1 to 60 characters; without it the title is the project name, as before.
  `pxsig init --label <text>` writes it, and a person at a terminal setting up a new config is asked
  once (Enter keeps the name; CI, an assistant or piped output is never asked). `pxsig config` shows
  the title, and the project switcher lists projects by their label.
- **The versions that drew the page.** Hovering "pxsig" in the top bar shows the pxsig, engine and
  UI contract versions; the Help section ends with the same line as text. The dashboard data gains
  `label` and `versions` (additive).
- **UI contract 1.1.0: an optional `Tooltip`** (`content`, `children`). An adapter without it gets
  the element's native `title` (docs/ui/contract-changes.md). The hydrotik reference adapter maps it
  to its design system's Tooltip.
- **`pxsig setup <assistant>`**, for example `pxsig setup vscode`, the same as `--assistant
  vscode`. Before, the word after `setup` could only be the step name and `setup vscode` exited 2.
  `pxsig version` is the same as `--version`.

### Changed

- **Contributors: one format for the repository.** oxfmt with the hydrotik monorepo's settings, and
  `cargo fmt`, checked in `Clean repository` and the Linux `Rust` job and applied to staged files
  by the pre-commit hook. The one-time reformat is listed in `.git-blame-ignore-revs`
  (`git config blame.ignoreRevsFile .git-blame-ignore-revs`). Nothing in the published packages
  behaves differently.
- **Contributors: oxlint, sherif, clippy and commitlint run in CI** (`Clean repository` and the
  Linux `Rust` job; no job names changed). oxlint errors fail; oxlint warnings may only go down
  against `scripts/lint-warnings-baseline.json`. The release checks each packed tarball with
  publint. `pnpm install` sets up git hooks that lint staged files and check commit subjects
  (CONTRIBUTING.md). Apart from the inspector fix, nothing in the published packages changes.
- **The Rust toolchain is pinned to 1.99.0** (`rust-toolchain.toml` and every workflow), so
  clippy's lints and the release binaries change only when the pin is bumped on purpose. The
  release binaries were already built with 1.99, the current stable.
- **The dashboard bundle ships unminified.** `dist/dashboard/assets/app.js` in the npm package now
  reads as code, so a reviewer can audit what runs. `PXSIG_DASHBOARD_MINIFY=1` at build time (also
  for `pxsig dashboard build`) minifies it.
- **The published `package.json` files carry no `scripts` or `devDependencies`.** `pxsig`'s
  `prepack` pointed at a file outside the package; the release now runs that step itself, strips
  both keys (`scripts/pack-manifest.mjs`) and fails if a packed manifest still has them.
- **The research harness's token overrides are no longer code.** A scenario's `tokens` value is a
  literal, `{ "scale": n }` or `{ "mix": colour, "amount": pct }`; the `"fn:<body>"` form is refused
  with a message (`tools/`, not part of the npm package).

### Fixed

- **The dashboard passes axe on every screen `pxsig dashboard check` renders** (62, both themes), with
  no visible change: each screen was compared pixel for pixel before and after.
  - The loading and load-error pages, the Storybook panel and the decision window it opens have a
    main region and a level-one heading (read by assistive technology, not drawn). The panel's
    story title is a level-two heading, below it.
  - A heatmap tile's text is read as "Card 2 stale of 2", so it is inside the tile's name (WCAG
    2.5.3, label in name); it was read as "Card2 stale of 2".
  - An alert's title is not a heading: the hydrotik reference adapter removes the heading role from
    its design system's title, as the default dashboard draws it as bold text. The UI contract says
    so; no props changed, so the contract version stays 1.1.0.
- **The container image's smoke test installs the examples with the repository's pnpm.** The staged
  example sits outside the checkout, so Corepack fetched the newest pnpm (12), which fails on
  ignored build scripts; the 0.5.0 image build stopped there, before pushing anything.
- **The inspector no longer breaks React's rules of hooks.** A hook ran after an early return, so a
  render without an entry followed by one with an entry could fail with "Rendered more hooks than
  during the previous render". Found by the new linter.
- **The Windows engine runs without the Visual C++ Redistributable.** 0.5.0's `pxsig.exe` imported
  `VCRUNTIME140.dll`, which is not part of Windows, so on a machine without it the engine did not
  start. It is now built with the C runtime linked in (`crt-static`), and CI and the release fail
  when a built `pxsig.exe` imports a Visual C++ runtime DLL.
- **"run pxsig_check first"** (an MCP tool's name) in the CLI's messages now reads "run a check
  first (pxsig check, or the pxsig_check tool)".
- **`pxsig help platforms`** lists every program pxsig starts, `fc-list` and `docker` included.
- The docs said the published package runs on Node 20; it needs 22 (`engines`, since 0.5.1's
  scanner changes). `docs/cli.md` lists the `catalog` help topic.
- **CI:** the browser is installed before the `pxsig` suite, so its 4 browser tests (render
  environment, server flows) run on every OS instead of skipping. Cargo runs with `--locked`
  everywhere.

### Security

- **pxsig evaluates no code at runtime.** axe-core is added to the rendered page with Playwright's
  `addScriptTag` instead of `new Function`, in `check` and `dashboard check`.
- **`SECURITY.md` lists what package scanners report** (programs started, network, URL strings,
  environment, filesystem, dynamic import, native binaries, the bundled page) with where each is in
  the code and what bounds it. The links in the coding-assistant marker table moved from the code
  to `docs/agents.md#sources`.

## 0.5.0 - 2026-10-27

The environment release. Every render records the environment that produced it, every baseline
keeps it, and a check says when a render and its baseline came from different machines
(`--strict-env` refuses instead). A pinned Linux image, `ghcr.io/hydrotik/pxsig`, renders the same
pixels everywhere, either for the whole check or only for the browser. Each gate can be set to
`warn` while a team adopts pxsig, and only committed config or a person at a terminal can do it.
`pxsig dashboard check` renders every dashboard screen on an organisation's own adapter beside the
reference dashboard. Read **Behaviour changes** first: new axe violations now print an ADVISORY line
(exit 0; `enforcement.gates.a11y: "off"` restores the old output).

### Behaviour changes

- None with the default settings. Baselines written before this version record no environment and
  compare as `unknown`, which never warns or refuses; the new line, `summary.md` line and setup
  warning appear only once baselines record an environment and a render's differs.
- **New axe violations are a gate on `warn` by default.** With no `enforcement` key every exit
  code and report is as before, except when a run finds a new violation (one not on an entry's
  accepted list): `check` then prints one `[pxsig] ADVISORY: would have failed (exit 1): N entries
  with new a11y violations. Not blocking.` line, `summary.md` opens with an advisory lead and
  `check.json` carries `enforcement`. The exit stays 0 and no readiness line is written.
  `enforcement.gates.a11y: "off"` removes it; `"enforce"` makes new violations fail the run
  ([migrating.md](docs/migrating.md)).

### Added

- **The container image `ghcr.io/hydrotik/pxsig:<pxsig>-pw<playwright>`** (amd64 and arm64, amd64
  canonical): pxsig and its engine, Playwright's three browsers and a fixed font set on Ubuntu
  24.04, so renders are the same on every machine. Tags never move (`-rN` for a rebuild) and there
  is no `latest`; each image has a provenance attestation. Built by `.github/workflows/image.yml`
  after each release, by hand for a new Playwright, with a weekly check for one
  ([docs/container.md](docs/container.md)).
- **Two ways to use it.** The whole check in the container (`docker run … pxsig check --full`), or
  only the browser: `pxsig browser start|stop|status` runs Playwright's browser server in the image
  on `127.0.0.1`, and `--browser <ws>` (also `PXSIG_BROWSER_WS`, `capture.browserEndpoint`) makes a
  check or `pxsig serve` render there while Storybook and the engine stay on the host. The render
  environment then reports the container's browser and image.
- **`PXSIG_PLAYWRIGHT`**: a Playwright package folder pxsig loads before the project's (the image
  sets its own). `pxsig doctor` warns (`image-mismatch`) when, inside the image, the Playwright or
  the pinned pxsig differs from the image's.
- `docker` joins "Programs pxsig starts" (docs/platforms.md): only `pxsig browser` starts it.

No behaviour change: without the image, `--browser`, `PXSIG_BROWSER_WS`, `capture.browserEndpoint`
or `PXSIG_PLAYWRIGHT`, browsers launch and Playwright resolves exactly as before.
- **`pxsig dashboard check`**: every dashboard feature's screens rendered on a project's adapter
  build (`pxsig dashboard build`), from sample data that ships with pxsig, in both themes, with
  Playwright's Chromium. It writes a gallery (`node_modules/.cache/pxsig/dashboard-check/index.html`)
  that sets each screen beside the same screen on the prebuilt reference dashboard, plus
  `report.json` and `summary.md`, and runs axe on each screen. Axe findings are advisory;
  `--strict` makes any of them fail. Exit 1 when a screen does not render (its landmark never
  appears, or the page throws); 2 with no build, no Chromium, or an adapter for an older major UI
  contract. It reads no project data, answers the dashboard's requests itself (nothing is written)
  and writes only its output folder. `--only <feature,…>` and `--themes` narrow it; `--reference
  <dir>` names another dashboard to compare against. It replaces the hand walk-through in
  docs/ui/build-adapter.md "Verify" (kept as the fallback without Chromium).
- **Screens in the feature registry.** Each feature in the dashboard's `src/ui/features.ts` lists
  the screens the check renders (a sample scenario, an address, clicks, and the landmark that shows
  it rendered); `node scripts/ui.mjs check` fails a feature without one. The sample scenarios
  (`fixtures/scenarios.mjs`) are shared with the dashboard's own browser tests.
- `examples/custom-ui` gains `pnpm dashboard:check`, and the end-to-end examples run it on every
  pull request, on macOS, Linux and Windows.

No behaviour change: a new subcommand; nothing else reads the new files.
- **Every render records its environment, and every baseline keeps it.** A check collects, once per
  browser, which browser and version, Playwright, OS, a font-measurement digest, screen scale, GPU
  class, colour gamut, timezone, locale, capture pipeline and pxsig versions produced the renders
  (docs/configuration.md#env). A baseline written from a render keeps that render's environment in
  its `.psig` header (`env`; an approval in the dashboard writes the environment of the render being
  approved, never of the approving machine). Nothing in it names the machine or a person: no host
  name, user name, GPU model or font list.
- **Renders compared with their baseline's environment.** Each `check.json` row gets `env`,
  `baselineEnv`, `envMatch` (`same`, `compatible`, `mismatch`, `unknown`) and `envDiff`; the report
  gets `envs` and `summary.envMismatch`. A mismatch in a major field (the browser's major version,
  the fonts, the GPU class, timezone, locale) adds one `[check] env:` line, a line in `summary.md`,
  and an `env-mismatch` setup warning in `pxsig doctor` and the dashboard's coverage banner. MCP
  `pxsig_status` gains `env`, `pxsig_entry` the row's env fields.
- **`check --strict-env`** (config `env.strict`, `PXSIG_STRICT_ENV=1`) refuses before rendering,
  exit 2, when a selected baseline was approved in a different environment. Off by default.
- **Config `env.ignore` and `env.fontProbe`**: fields left out of the comparison, and font families
  measured besides the generic ones.
- **`pxsig baseline --env @file`** writes each entry's environment into its header; `pxsig attach`
  keeps every header key it does not own.
- **`engine-old`** setup warning: an engine binary older than the CLI writes baselines without `env`.
- **Warn mode.** `enforcement` in `pxsig.config.json` (or the workspace file's `defaults`) sets
  each gate to `enforce` (as before) or `warn`: `visual` (`check`), `a11y`, `verify` (`approve
  verify`'s baselines with no log line), `env` (`--strict-env`'s refusal), `doctor`, `stale`. A
  warned gate runs the same checks on the same selection and exits `advisoryExit` (0, or 10 to 125)
  where only it would have failed. It says so everywhere: ADVISORY first and last lines on the
  CLI, `enforcement` and `git.head` in `check.json` (with the gates each status context carries),
  a lead block in `summary.md`, a `pxsig.enforcement` property in `junit.xml`, `enforcement` and
  `wouldFail` in `history.ndjson`, the setup codes `enforcement-warn`, `enforcement-ending` and
  `enforcement-expired` in `pxsig doctor` and the dashboard banner, an `Enforcement` row in
  `doctor`, a `Warn mode` row in `status`, the gate table in `pxsig config`, and MCP fields
  (`pxsig_status.enforcement`, `pxsig_check`'s `enforcement` and `wouldFail`, `pxsig_history`'s
  `wouldFail`). Setup errors and person-only refusals are never warned; a mismatched baseline or a
  rewritten log fails `approve verify` in every mode. Only committed config, or `--warn` from a
  person at a terminal, lowers a gate; `--enforce` and `PXSIG_ENFORCEMENT=enforce` raise one for
  anyone; `PXSIG_ENFORCEMENT=warn` is refused. `warnUntil` ends warn mode on a date, announced
  from `noticeDays` before. Each warned run adds a line to a readiness tally in the repository's
  state folder outside the repository (shared by every worktree; 90 days, 5,000 lines per project
  and gate set).
- **`--sarif <file>`** on `check --full` and `pxsig a11y`: new axe violations as SARIF 2.1.0, for
  code-scanning viewers. Changes no exit code.

### Changed

- **The first check after upgrading reads no cached results.** Cached check results now carry the
  baseline's environment id, so the cache key changed and the first run re-compares every entry
  (the renders are the same; it only takes the engine's full time once).
- **On Linux, pxsig starts `fc-list`** (when fontconfig is installed) once per browser launch, for
  a digest of the installed fonts (`fonts.system`, informational). It is listed in
  docs/platforms.md, "Programs pxsig starts". Never on macOS or Windows.

### Fixed

- **The release workflow publishes the packed tarballs.** `npm publish` was given
  `release-files/<name>.tgz`, which npm reads as a GitHub repository, so the 0.4.0 run failed
  before publishing anything. The path now starts with `./`, and a dry run tests that step: `npm
  publish --dry-run` for a new version, `npm pack --dry-run` for one already on npm (npm refuses
  even a dry-run publish over a published version).

## 0.4.0 - 2026-10-26

The trust release. Decisions that change a baseline need a person, and the log says how each one
was made, never who: approvals come from the terminal or from the dashboard through a one-time
link, assistants are recognised and refused, and `approve verify` is strict by default.
Selection no longer misses a change: every changed path is classed, imports of every kind are
followed, and an untraceable change checks everything and says why. pxsig now runs and is tested
on macOS, Linux and Windows, survives interrupted writes, prunes accepted accessibility rules that
no longer fire, ships help for every command, and publishes checksums, provenance attestations and
SBOMs with each release. Read **Behaviour changes** before upgrading: `approve verify` fails
baselines with no log line (`--adopt` covers them), and more pull requests check every entry until
`affects.ignore` lists the paths that never change a render ([docs/migrating.md](docs/migrating.md)).

### Behaviour changes

- **More coding assistants are recognised, in a real terminal too.** pxsig read five variables
  (Claude Code's and Codex's sandbox ones, and `PXSIG_AGENT`). It now reads the marker each
  assistant sets in the shell it runs commands in: `AI_AGENT` (VS Code agent mode, Claude Code,
  opencode), Copilot's, Claude Code's, Codex's, Gemini CLI's, Cursor's, Cline's, Roo Code's, Amp's
  and opencode's (docs/agents.md#markers). Under any of them the commands that need a person
  (`approve apply`, `approve undo`, `approve verify --adopt`, `check --full --update`, `doctor
  --repair --apply --prune`, `doctor --repair --only log-torn --apply`, `serve --link`) exit 3,
  and output is plain Markdown. Before, Copilot agent mode, Gemini CLI, Cursor, Cline and Roo
  Code ran them when they had a terminal. A person whose terminal sets one of these (the Claude
  Code IDE extensions' integrated terminal sets `CLAUDECODE`) runs those commands in another
  terminal. Editor variables (`TERM_PROGRAM`, `VSCODE_*`, `CURSOR_TRACE_ID`) are not markers.
- **Refusals say why.** Exit 3 is unchanged; the message now names the reason: "refused under
  copilot (AI_AGENT=github_copilot_vscode_agent)", "refused in CI (CI is set)" or "refused: output
  is piped".
- **Log lines written under a marker carry `agent`** (the assistant's name, never a person's).
  A `pxsig serve` started under a marker records it on the decisions an assistant sends (`via:
  mcp`), never on one a person made through the dashboard link or the CLI. Additive; `approve verify` reads lines with and without it.
- **An adapter written for an older major UI contract is refused.** `pxsig dashboard gaps` reports
  it as a problem (exit 1) and `pxsig dashboard build` refuses (exit 2), printing the migration
  notes; `pxsig serve` does not serve a build for another major contract and keeps the prebuilt
  dashboard. With contract 1.0.0 this cannot happen yet: every existing adapter is a 1.0.0 adapter.
  An adapter written for an older minor version builds as before, with a line naming what falls
  back.
- **An approval cut short by a crash is `interrupted`, not a mismatch.** When a baseline was
  written but its log line was not (the process died in between), `pxsig approve verify` lists it
  as interrupted, with `pxsig approve undo <batch>` as the next step, instead of "written outside
  the trail". The exit code is still 1. Only a batch that started after the entry's last log line,
  and whose snapshot holds the bytes that line logged, counts.
- **A live lock holder is never taken over for a quiet heartbeat alone.** The store lock now
  carries a heartbeat (every 5 s); a holder whose process is alive keeps the lock even when it has
  gone quiet (a laptop that slept). After 10 minutes without a heartbeat, a person running a
  writing command at a terminal may take it over by typing `TAKE OVER`; agents and CI get exit 3.
  A lock whose process is gone is still taken over at once, as before.
- **`approve verify` no longer fails on a torn approval-log line.** It used to stop with a JSON
  error; it now leaves the line out and counts it (`torn`).
- **The dashboard decides through the dashboard link, and no token is in any page.** The server
  put a token into the dashboard page whenever a request looked like a browser loading it, so a
  script sending two headers could read it and approve. Now `pxsig serve`, started by a person at a
  terminal, prints a one-time link (`…/report/#ticket=…`, two minutes, single use; macOS opens it);
  the page trades it for a cookie scripts cannot read, and approve, reject and accept carry that.
  Reading, checks, repairs and bookmarks work as before; the first decision in a tab without the
  link says how to get it. `pxsig serve --link` prints a new link. This supersedes the Unreleased
  "Security" entry's "one in the dashboard page when a browser loads it": reconcile it at release.
- **The Storybook panel decides through a small window.** Its frame is on another site, where the
  cookie is not sent: approve, reject and accept open a small window of the pxsig server for a
  moment, which records the decision and closes.
- **No personal data in new log lines.** Approval, repair and accessibility-decision lines no longer
  carry `by` (the git email, else the OS user name); the commit and the pull request say who.
  `approvals.identity: "git-email"` keeps the old field. Old lines are unchanged and still read.
- **`pxsig <command> --help` prints that command's page.** It printed the full command list; now
  it shows the command's usage, flags (with defaults and the setting or variable each overrides),
  exit codes, what it changes and examples (`pxsig check --help`, `pxsig approve apply --help`).
  `pxsig --help` and `pxsig help` alone print the command list as before.
- **`pxsig help <name>` prints one page** for a command, a subcommand, a topic (`approvals`,
  `exit-codes`, `platforms`, `dashboard`, `ci`), a setting (`pxsig help gate.threshold`) or
  `global`. Any name used to print the full list; an unknown one now exits 2 and names the
  nearest.
- **Selection follows every kind of import** (docs/ci.md, "What counts as an import"). The graph
  used by `check --since/--changed`, `pxsig affected`, `pxsig_affected` and `pxsig_check` now
  reads:
  - any imported file type (`.json`, `.svg`, `.md?raw`, fonts, images), CSS `@import`, `@use`,
    `@forward` and `url()`, `export … from`, `new URL('…', import.meta.url)`,
    `import.meta.glob`, `require.context`, `url()` in strings, and template-literal imports;
  - the TypeScript source behind a `.js` specifier, `tsconfig.json` `paths` and `baseUrl`,
    `package.json` `imports`, and the project's own and workspace packages through `exports`, a
    build output mapped back to its source;
  - imports from the Storybook config and other "affects every entry" folders: a file only
    `preview.tsx` imports (a global style sheet, the font faces) now selects every entry, where
    it selected nothing.
  More entries are selected than before, never fewer.
- **Unresolved imports are checked on every run.** An import pxsig cannot follow (a `virtual:`
  module, an unknown alias, a computed `import()`) adds the entries that reach its file to every
  run, and every entry when that file affects every entry (a fail-safe line, class
  `unresolved`). `pxsig affected` lists them. Watch and staleness leave them out.
- **`check --since/--changed` no longer misses a change.** When the selection is unsure, it now
  checks every entry and says why, where it used to select nothing silently. Each changed path
  gets one class (docs/ci.md, "How selection decides"). This applies to `check --since/--changed`,
  `pxsig affected`, and the MCP tools `pxsig_affected` and `pxsig_check`.
  - A changed `.psig` selects its entry. An approval-only pull request is now checked against
    renders from the job, where it checked nothing.
  - A changed `a11y.json`, manifest, `approvals.ndjson` or `a11y-decisions.ndjson` selects the
    entries whose records changed. A rewritten log, or a file that does not parse, selects every
    entry.
  - A path outside `srcRoot`, or a file under `srcRoot` that is not a module (an unimported
    `.json` or `.md`), selects every entry, unless `affects.ignore` lists it. **With no ignore
    list, most pull requests in a monorepo now check every entry.** After upgrading, run
    `pxsig affected --since origin/main` on a few recent pull requests: every `outside` line is a
    candidate for `affects.ignore`.
  - With no merge base (a shallow clone), every entry is selected, with a warning, where it
    diffed against the ref itself.
  - The workspace file and `storybook.configDir` now select every entry, like the project config.
- **Paths.** A rename counts both its old and its new path. Non-ASCII file names match. In a
  workspace nested inside the repository, committed changes now match (they never did); a path
  outside the workspace is `$repo/<path>`. A path through a symlinked folder is resolved.
- **Output.** `affected --json` gains `files` (each path's status, class, what it selects and
  why), `traced`, `mergeBase`, `warnings`, `baselines`, `records`, `removed`, `failSafe`,
  `ignored` and `otherSuites`. Its `reason` names the first path that selected everything.
  `pxsig affected` and the `check` line list those paths. `summary.md` gains one line, only then:
  "All N entries selected: `<path>` (`<class>`)".
- **Watch and staleness are not gates.** `serve --watch` now re-checks after any edit under
  `srcRoot` (not only code files), using the traced selection, and prints what it could not
  trace. Staleness also uses the traced selection, so it reports no more `stale` entries than
  before.
- A module under `srcRoot` that no story reaches (a test, a script, a docs-only `.mdx`) still
  selects nothing; `.mts`, `.cts`, `.cjs` and `.mdx` files are now read as modules.
- **`check --full --update` exits 3 when refused** (piped, in CI or under an agent), as every
  other command that needs a person does; it exited 2. A wrong confirmation phrase exits 1
  ("not confirmed: nothing was written"), as in `approve apply` and `approve undo`; it exited 2.
- **An installed pxsig no longer falls back to the project's `target/release/pxsig`.** Without its
  platform package it now says that package (`@pxsig/cli-<platform>-<arch>`) is missing. Only a
  clone of pxsig itself uses its own `target/release/` build; `PXSIG_BIN` still overrides both.
- **On Windows, `pxsig serve` no longer opens a browser.** It printed the dashboard link and also
  ran `start` through `cmd.exe`; it now only prints the link (VS Code's terminal and Windows
  Terminal make it clickable). macOS keeps reusing an open Chrome tab, else `open`; Linux keeps
  `xdg-open`.
- **`pxsig approve verify` is strict by default.** A baseline with no line in `approvals.ndjson`
  now fails (exit 1), where it was listed and passed. The failure names the entries and prints the
  exact `pxsig approve verify --adopt` command, which a person runs once for baselines from before
  the log existed. `--no-strict` keeps the old result. `pxsig doctor` warns first
  (`verify-unlogged`); see docs/migrating.md. An entry with no baseline yet is no longer counted
  as one "without a log entry".
- **`pxsig check` stops on a conflicted store.** A merge or rebase that left baselines or store
  files conflicted makes `check` exit 2 with the files and the steps, and `doctor` reports
  `store-conflict` (an error). docs/ci.md gains "Rebasing with baselines".
- **`summary.md` gains one line when a `check --since` range changed baselines**: "Baselines
  changed in this PR: N (… approved in the dashboard, … in the terminal, … via MCP)", naming any
  assistant marker on those lines, never a person.

### Added

- **`pxsig a11y --prune`**: accepted axe rules that no longer fire, taken off `a11y.json`. Each
  accepted rule is listed as `prunable` (a row checked after the entry's last accessibility
  decision and last approval, not stale, where axe ran and the rule did not fire), `still-fires`,
  `stale` or `not-covered`, with the command that would decide the rest. `--dry-run` writes
  nothing, is anyone's (assistants included) and exits 0. Without it, a person at a terminal types
  `PRUNE <n> RULES`; only the prunable rules are removed, each entry's removal is a line in
  `a11y-decisions.ndjson` (`action: "prune"`, `via: "cli"`, the batch, the reason and the row it
  relied on), and a decision made in between refuses the whole prune (exit 1). Through `pxsig
  serve` when it holds the store (new route `POST /__pxsig/a11y-prune`, the CLI's token only), so
  the dashboard updates; otherwise under the store lock. Refused (exit 3) when piped, in CI or
  under an assistant's marker. Filters: `--component`, `--mode`, `--only`; `--reason`.
- **`pxsig_a11y { prune_plan: true }`** (MCP): the same list, read-only. No tool removes rules.

No behaviour change: a new flag, a new server route and a new log action. After a prune the
Accessibility view's accepted counts are lower.
- **`pxsig setup`**: the coding assistant's recipe. It prints the MCP entry, which starts the
  server with the local install (`node node_modules/pxsig/bin/pxsig.mjs mcp`, no `npx`), the policy
  that can turn MCP off on a managed machine, and the instruction for the assistant not to
  approve. A person at a terminal is asked which assistant is used and may create the
  repository's MCP file and instruction file, each on a typed yes and only when it does not exist;
  an existing file is never edited. `--assistant <name>` and `--print` (writes nothing; always so
  in CI, piped and under an assistant).
- **`pxsig doctor` shows the assistant marker** this shell carries ("Running under"), and its JSON
  has `agent`.
- **`pxsig_status` has `approvals.level`**, and the MCP server's instructions tell the model
  never to approve or accept and to ask the person to review in the dashboard.
- **`pxsig help agents`**.
- **The UI contract has a version.** `CONTRACT_VERSION` (1.0.0) in the dashboard's contract,
  separate from pxsig's; `docs/ui/contract-changes.md` lists each version. A UI adapter records the
  one it was written for in its `conformance.json` (`"contract": "1.0.0"`; without it, 1.0.0).
  `pxsig dashboard gaps` shows it against this pxsig's, and the build stamps both.
- **New tokens and icons can carry a default** (`TOKEN_DEFAULTS`, `ICON_DEFAULTS`), so adding one
  no longer breaks every adapter: an adapter that does not map it gets the default.
- **The contract is locked.** `src/ui/contract-lock.json` records it; `pnpm ui:check` fails when the
  contract changes without a version bump of the right size (major for a removed component or prop,
  a new required component, or a token or icon without a default) and a `contract-changes.md`
  section. `node scripts/ui.mjs lock` records a change.
- **`log-torn`** (setup problem, `warn`): approval-log lines a crash cut short. `pxsig doctor
  --repair --only log-torn --apply` removes them after a typed `REMOVE <n> TORN LINES`, at a
  terminal only (exit 3 otherwise), never beside the server; complete lines keep their bytes.
- **Fencing.** Before each batch of store writes (the server's, `check --update`, `approve undo`,
  `verify --adopt`, `doctor --repair --apply`, `migrate --apply`) the writer checks the lock is
  still its own, and stops with "lock taken over by …: nothing more was written" if not.
- **The lock's heartbeat age** in every message that names the holder.
- **Every new log line names the pxsig that wrote it** (`pxsig: "<version>"`). `approve verify`
  marks drifted baselines last logged by an older pxsig (a teammate who has not upgraded).
- **`requires` in `pxsig.workspace.json`**: a version range; a pxsig outside it refuses to run there,
  and `doctor` warns about installs outside it (`version-required`). pxsig 0.3.x does not read it.
- **`approvals.level`**: `standard` (the default); `strict` is reserved and refused for now.
- **Dashboard pages carry a Content-Security-Policy** (scripts and data from the server only) and
  every response `X-Content-Type-Options: nosniff`.
- **CI runs the published pxsig 0.3.2 against a store this version wrote** (`scripts/compat-old.mjs`):
  it reads the new lines and the store, and ignores `requires`.
- **One help source** in the package, `src/help/` (commands, every config key, topics), read by
  `pxsig help`, `--help` and the MCP's new read-only `pxsig_help` tool. A test keeps it in step
  with the code, `docs/cli.md`, `docs/configuration.md` and the dashboard's Help page.
- **One folder per machine for pxsig's own files** (`docs/platforms.md`): macOS
  `~/Library/Application Support/pxsig/`, Linux `$XDG_CONFIG_HOME/pxsig/`, Windows
  `%LOCALAPPDATA%\pxsig\` (never the roaming profile). It holds `settings.json` for `pxsig setup`
  (a later release) and, on Windows, the token files. `pxsig doctor` prints the settings path
  (marked "not set up" until then) and the token folder.
- **Tested on macOS, Linux and Windows.** CI runs the Rust tests, the package tests and the
  examples on all three on every pull request; each release build checks that its binary starts.
- **`doctor` warns about cross-platform store problems.** `line-endings`: a store record checked
  out with CRLF, or `.psig` files git would convert. `path-portability`: a baseline path Windows
  cannot hold (reserved names like `CON`, a trailing dot or space, `<>:"|?*`, over 240 characters)
  or two paths that differ only in case. Both are warnings: `doctor`'s exit code is unchanged.
- **Releases carry checksums, provenance and SBOMs.** From 0.4.0 each GitHub release has
  `SHA256SUMS`, a provenance attestation for every file (the npm tarballs, the raw binaries and the
  dashboard), and CycloneDX SBOMs for the npm package and the Rust engine. npm publishes the exact
  tarballs that were checksummed. Verifying: `docs/releasing.md#verifying-a-release`. No change to
  what pxsig does.
- `affects.aliases` (specifier prefix → path) for aliases only a bundler knows, and
  `affects.unresolved` (globs) to accept a file's unresolved imports.
- `affected --json` gains `unresolved` and `remote`; `pxsig_affected` returns the unresolved
  imports that add entries.
- **A nightly scale benchmark.** `scripts/bench/run.mjs` generates a store the size of a large
  design system (2,742 baselines, 537 stories) and times `affected --since`, `list`, `doctor`,
  `approve plan` and the dashboard's data against fixed budgets and the last release's times
  (docs/benchmark.md). For maintainers: nothing in pxsig's behaviour changes.
- `affects.ignore` (default `[]`): globs for changed paths that select nothing when nothing
  traced claims them. Anchored like `affects.extra`, plus `$repo/` for paths outside the
  workspace; `*`, `**`, `?`, `{a,b}`. It never hides a baseline, a store file, an "affects every
  entry" path or a module a story imports.
- The run manifest carries `store` (the store's record files) and `affectsIgnore`; an older
  engine ignores both.
- **`check --full --update --kind <word> --reason <text>`** writes the kind and reason on every
  log line. `--kind environment` re-takes baselines for a new render environment and leaves
  `a11y.json` as it is. The server accepts kinds up to 16 characters (it cut them at 10).
- **The programs pxsig starts are listed, and nothing else is started.** `docs/platforms.md`
  lists each program, when and why: `node`, the engine, `git`, `ps` (macOS, Linux), `osascript`
  and `open` (macOS), `xdg-open` (Linux), and Playwright's browser. One module starts them and
  refuses anything else, including any shell; a test fails if code elsewhere starts a process.
- **`pxsig serve --debug`** (or `PXSIG_DEBUG=spawn`) prints every program pxsig starts, with its
  arguments. A start blocked by a policy (AppLocker, WDAC) names the program and points to the
  list.
- **A component catalog for mapping another design system onto the dashboard.**
  `docs/ui/catalog/hydrotik.catalog.json`, exported as `pxsig/ui/catalog/hydrotik.json`, describes
  every component family of the reference adapter's design system:
  - what it is and when to use it;
  - which ones the dashboard uses (`usedBy`, `pxsigParts`);
  - the equivalent component in eleven other design systems, with a doc link and how closely it
    matches;
  - the names that mean different components in different systems (`collisions`).

  The `systems` section marks Polaris as archived. The schema, the commit the copy came from and
  a README with the mapping steps sit beside it. `pxsig help catalog` summarises it.
  `scripts/sync-catalog.mjs --from <hydrotik checkout>` refreshes the copy, and a test fails when
  the reference adapter's imports and the catalog's `pxsigParts` disagree. No behaviour change.
- `pxsig approve verify --since <ref>`: fails when the approval log was rewritten rather than
  appended to since the merge base, or when there is no merge base. `--suite <name>` and
  `--all-suites` verify suite manifests; a suite whose manifest is not committed is listed, not
  failed. `--adopt` takes `--suite` / `--all-suites` too.
- `pxsig approve log --trace`: the commit that added each batch's lines and the pull request that
  merged it, from git. It prints no names or emails.
- Docs: the required-check recipe runs `approve verify --all-suites --since`, checks everything on
  every push to main and nightly, and keeps one `pxsig-drift` issue for failures there;
  `local-ci.md` has a cron and a launchd example; "Publishing the report", "Repository size", and
  a roles table in `codeowners.md`. SECURITY.md lists every MCP tool and what it can change.

### Changed

- **A person's decision is not marked with the server's assistant.** A `pxsig serve` started under
  an assistant marker no longer writes `agent` on decisions made through the dashboard link
  (`via: dashboard`, and the undo an un-approve writes) or sent by the CLI (`via: cli`).
  Decisions an assistant sends over MCP still carry it.
- **On Windows, the server's token files live in the user's profile.** `serve-<port>.token` and
  `serve-<port>.mcp.token` move from the workspace's `node_modules/.cache/pxsig/` to
  `%LOCALAPPDATA%\pxsig\tokens\<workspace>\`, which only the user (and SYSTEM and administrators)
  can read; a file mode set there protected nothing. pxsig changes no permission and runs no tool
  for it. macOS and Linux keep the files where they were, with mode 0600.
- **New stores keep their records LF.** `pxsig init` writes `*.json text eol=lf` and
  `*.ndjson text eol=lf` into a new store's `.gitattributes`, beside `*.psig binary`. Existing
  stores are not changed; `doctor` names the lines to add.

### Fixed

- **Records are written whole.** Every JSON record pxsig writes (reports, review, a11y baseline,
  manifests, plans, `server.json`, settings, the lock) goes to a temporary file, is flushed, then
  renamed over the old one, retried while Windows holds the file; a failed write (a full disk)
  leaves the old file. Log lines are appended in one write, and a torn tail is closed off first so
  it never swallows the next line. Baselines restored by `approve undo` are written the same way.
- **Windows paths.** `pxsig affected --json` and the diff artifacts print `/` paths on Windows
  (they printed `\`). Absolute `--changed` paths are made repository-relative (they selected
  nothing), comparing a Windows path without regard to case.
- **`pxsig serve` stops on Ctrl+Break** in a Windows console as it does on Ctrl+C, releasing the
  store lock.
- **The dashboard opens a report whose summary is incomplete.** A `check.json` with an empty or
  partial `summary` (written by hand, by an older run, or cut short) stopped the page with
  "Cannot read properties of undefined (reading 'join')". The dashboard now reads a missing count
  as 0, missing modes as none, and a missing timing as a dash, in every section.

### Security

- **The server's decision routes need a person.** `pxsig approve apply` refuses to run when output
  is piped, in CI or under an agent, but `POST /__pxsig/approve` (and `approve-story`, `reject`,
  `unreview` and the `a11y-*` decisions) accepted any local request, so an agent could approve
  baselines with `curl`. These routes now need one of the random tokens the server makes when
  it starts, sent as `x-pxsig-token`: one in the dashboard page when a browser loads it, one in
  `node_modules/.cache/pxsig/serve-<port>.token` (mode 0600) for `pxsig approve apply`. Without one
  the answer is 403, "approving needs a person: use the dashboard or `pxsig
  approve` in a terminal". A dashboard tab opened before the upgrade needs a reload once `pxsig
  serve` is restarted, and `pxsig approve apply` against an older server asks for a restart.
  This is a guard, not authentication: a process running as you can still read the token file.
- **The MCP can no longer approve.** `pxsig_review` loses `approve`, `a11y-accept` and
  `a11y-unaccept`; it keeps `reject`, `a11y-reject` and `unreview` / `a11y-unreview` of a
  rejection. It sends the server's MCP token (`serve-<port>.mcp.token`, 0600), which the server
  accepts on those four routes only, logged as `via: "mcp"`; its unreview of a person's approval or
  accept is refused.
- **`via` in the approval log is the server's.** It was taken from the request body, so any caller
  could log `via: "dashboard"`. It is now the token the decision carried (`dashboard`, `cli` or `mcp`), and
  rejections record it too.
- **Cross-site requests and foreign hosts are refused.** A write whose `Sec-Fetch-Site` is not
  `same-origin` is refused like a foreign `Origin` (a project's Storybook may still ask for checks
  and repairs, never decisions), every request whose `Host` is not loopback is refused (DNS
  rebinding), and the dashboard page may be framed only by the server and the projects'
  Storybooks.

### Documentation

- **Recipes for teams and CI.** [docs/codeowners.md](docs/codeowners.md) maps baseline folders to
  `CODEOWNERS` so a baseline change needs its team's review, with an example in
  `examples/monorepo`; [docs/required-checks.md](docs/required-checks.md) makes the check a
  required status, with branch protection and a `merge_group` workflow that always runs and
  selects inside the job; [docs/local-ci.md](docs/local-ci.md) runs the same steps on a machine
  and posts commit statuses. `docs/ci.md` now gives `pxsig report`'s failure exit as 2.
- **docs/agents.md**: the markers, what they change, the approval level, the instruction for the
  assistant, and the MCP recipe for each assistant. **docs/mcp.md** registers the server with the
  local `node` command (`npx pxsig mcp` keeps working). SECURITY.md: a marker is a hint, not
  proof; the reviewed pull request is the guarantee.
- **Changelog fragments.** A pull request adds a file to `changelog.d/` instead of editing
  `CHANGELOG.md`, so open pull requests no longer collide on one file; a release merges them
  (`node scripts/changelog.mjs release <version>`). See `changelog.d/README.md`.
- `docs/cli.md` gains `pxsig help`, a `pxsig doctor` flag table, and `check --full`'s
  `--no-server` and `--timeout-s`.

## 0.3.2 - 2026-10-24

A new story takes one check (or one safe repair) to render and one click to approve every mode and
state, and check and repair errors reach the dashboard. The Overview is in two columns with a
heatmap of stale entries, section headers are in title case, and the README has product shots.

### Added

- **Checking a story that is not registered registers it.** `pxsig check <id>`, `pxsig check
  --full --only`, the MCP's `pxsig_check` and `POST /__pxsig/check` used to select from the manifest
  only, so a story just written was dropped (the MCP said `checked: 0` with no note). A name the
  manifest lacks is now registered first when Storybook is healthy, then rendered in the same run;
  the entries arrive NEW, with no signature, and the registration is logged in `repairs.ndjson`.
  A name that cannot be registered comes back in `skipped` with the reason.
- **Approve a story's entries together.** The inspector's **Approve story · N entries** approves
  every mode and state of a story that waits for a decision in one batch (`POST
  /__pxsig/approve-story`). It is a person's click in the dashboard; entries that pass, did not
  render or were rejected are left out with the reason, and each approval is logged and undone like
  a single one. The MCP has no such tool.
- **Re-check from the dashboard.** A **Re-check** button in the inspector, and on cards with
  nothing to inspect (a render error, a NEW entry not rendered yet), queues the entry on the server.
- `pxsig doctor --repair --stale`, `stale` on `pxsig_doctor` and `POST /__pxsig/repair`: re-check
  stale verdicts too (see Fixed).
- The dashboard opens in a theme a link names (`?theme=dark|light`), over the remembered one.
- **Stale entries by component.** A heatmap on Coverage and on the Overview: one tile per component
  with stale verdicts, coloured by its share of stale entries in five steps, with the count on the
  tile ("3 stale of 10"), highest share first. A tile opens Coverage filtered to that component.
  The UI contract gains an optional `Heatmap` (fallback: plain tiles with a swatch).

### Changed

- **Overview in two columns.** The counts stay across the top; below, open items and stale entries
  by component on the left, and on the right an errors card (render errors and coverage errors,
  each opening where it is fixed, with the safe repair; shown only while there are errors) above
  changed entries per run. One column on a narrow page. On the Overview the coverage banner leaves
  its errors to that card.
- Line charts mark their points solid in the series colour, smaller and with no outline.

### Fixed

- **One repair run for a new story.** "Run safe repairs" registered a new story's entries but
  planned the re-check before registering, so nothing rendered until a second click. The entries
  register adds are now rendered by the same run.
- Repairs: a story whose parameters cannot be read no longer aborts the register step (and every
  later step); it is reported and left out. An existing signature adopted at a new entry's path is
  logged.
- Repairs re-check only what needs it: entries with no usable verdict or render, and those a later
  step gates on. Stale verdicts (a warning) are listed for a person instead of re-checked: four
  render errors used to start a re-check of a thousand stale entries. Orphaned entries are never
  re-rendered.
- The repair's re-check reports what was recorded (`N of M entries re-checked`), and a check that
  could not run as `not re-checked: <why>`, logged as failed; it used to report "N re-checked"
  either way.
- A story checked alone whose render hit Storybook's error page (1 of 1) was taken for a broken
  Storybook and never recorded. Storybook now counts as broken only when three or more renders, and
  at least half, hit its error page; fewer are render errors like any other (server and `pxsig
  check`).
- Check errors reach the dashboard. A failed server check (Storybook down, a broken index) was
  broadcast as an event nothing listened to; the dashboard now shows a running check, and a failed
  one with its error until dismissed.
- Coverage banner: entries that wait for their first approval keep it open, counted on their own,
  with the review queue that approves them. They are warnings, so the banner used to close once the
  errors were repaired. The banner also names the command that moves orphaned baselines aside, and
  the Coverage tab has a "No baseline" count.
- Counts agree. Overview's "Changed" card counted every row not passing (new entries, render
  errors, approved ones); it now counts changes waiting for a decision. "Coverage errors" counted
  entries while the tab badge counted components; it now counts components. An approval marks its
  row in `check.json` (`approved`), so `summary.failed` leaves it out; `summary.changed` and
  `summary.approved` are new.
- `pxsig_doctor` with `repair: 'apply'` wrote the store without its lock. It now goes through the
  server that holds the store, or takes the lock, and refuses while another process holds it.
- A server re-check moves `check.json`'s `generatedAt` (the dashboard's "Last check"); `fullCheckAt`
  keeps when every entry was last checked together, which integrity's "last full check" now reads.
- A second server, started beside one that holds the store, wrote the integrity ledger and its run
  manifest into the store and replaced `server.json`, so clients looked for it instead of the
  running server. It now writes nothing into a store it does not hold and leaves a live server's
  `server.json` alone. `GET /__pxsig/integrity` waits for a reconcile already running instead of
  answering 503.
- `pxsig serve` passes SIGTERM and SIGHUP on to the server it starts; stopping the wrapper used to
  leave the server running with its port, locks and `server.json`.
- Storybook addon: the panel's buttons, "Open dashboard" among them, take their colours from
  Storybook's theme, and the inspector and the dashboard open in Storybook's light or dark mode.
- The placeholder reason of a NEW entry not rendered yet ("run Check, then approve") was hard-coded;
  it is in the copy file.

## 0.3.1 - 2026-10-23

Dashboard fixes: the inspector's Approve button stays in one place from entry to entry, the coverage
banner closes after a repair, icons match the design system's size, and the Overview's Duration
no longer reads NaN after a server check.

### Fixed

- Inspector: the header bar keeps one height and its actions one place from entry to entry. Approve
  moves on to the next entry, and the bar used to reflow with that entry's id, reasons, status badge,
  mode toggle and counter, so the button moved out from under the pointer. The id and reasons now sit
  on one line each (cut with an ellipsis, in full on hover), the badge and mode toggle sit beside the
  title, the counter has a fixed width, and Undo keeps its slot while hidden. On an entry with nothing
  to decide, Reject and Approve stay in place, disabled.
- Dashboard (hydrotik adapter): icons default to the design system's 14px instead of lucide's 24px.
  The theme toggle's sun and moon nearly filled their 28px button and read as different weights;
  they now match the other control icons. Icons sized by CSS (card affordances, Help) are
  unchanged.
- The Overview's Duration card read `NaN` after a check run from the server (`pxsig serve`: the
  dashboard's or the Storybook panel's Check all). The server's check wrote the counts but no
  timings, so a store whose last report came from the server had no `totalMs`. A full re-check now
  records `totalMs`, `renderWallMs`, `concurrency`, `pageLoads` and `rustEngineMs`; a partial one
  keeps the last full run's. A report without timings shows a dash.
- Coverage banner: closes on its own once a safe repair leaves nothing to repair. The repair's
  result message held it open until the page was reloaded, although the server had already pushed
  the clean ledger. The message now goes whenever the ledger turns clean or turns bad again.

## 0.3.0 - 2026-10-22

The dashboard can be built on any design system: a UI contract, a build-time adapter switch,
unstyled diff-viewer primitives, and the instructions an agent needs to write an adapter, shipped in
the package. The dashboard moves onto the design system's Navbar and passes axe.

### Added

- **The dashboard on any design system.** The dashboard renders through a UI contract of 42
  neutral components (`packages/dashboard/src/ui/contract.ts`); a UI adapter, chosen once at build
  time, implements them. The reference adapter renders exactly what the dashboard rendered before.
  `pxsig dashboard build` rebuilds the dashboard on a project's own adapter (`dashboard.ui` in
  `pxsig.config.json`), `pxsig dashboard gaps` reports what the adapter covers, and
  `PXSIG_DASHBOARD_DIR` serves the result. Optional components an adapter leaves out render plain
  fallbacks. The dashboard's source, its docs (`docs/ui/`) and two subpath exports ship in the
  `pxsig` package: `pxsig/dashboard` (the contract's types) and `pxsig/diff-viewer`.
- **Diff-viewer primitives.** The inspector's image stage is built on unstyled, accessible compound
  parts (`pxsig/diff-viewer`): state as `data-*` attributes, geometry as CSS custom properties,
  `className` and `render` props, controlled or uncontrolled.
- **Adapter documentation that CI keeps current.** `docs/ui/build-adapter.md` takes an adapter author
  (or an agent) through every contract component; `docs/ui/features.md` is generated from the
  feature registry. `pnpm ui:check` fails CI on a design-system import outside the adapters, or on
  a feature or component without its documentation.
- `examples/custom-ui`: a deliberately plain adapter, built end to end by `scripts/examples-test.mjs`.

- **`pxsig serve` finds a rebuilt dashboard.** When a project sets `dashboard.ui`, serve uses its
  `pxsig dashboard build` output (`node_modules/.cache/pxsig/dashboard`) while that is newer than
  the adapter's files and from the same pxsig version; otherwise it serves the prebuilt dashboard and
  prints the one command that rebuilds it. It never builds by itself. `PXSIG_DASHBOARD_DIR` still
  wins; without `dashboard.ui` nothing changes.
- **`pnpm typecheck`** (in CI): `tsc --noEmit` over the dashboard, the diff viewer, its test harness
  and the plain example adapter; with `PXSIG_DS_SOURCE`, the reference adapter too.

### Changed

- **Working in a clone needs Node.js 22.18 or later** (the repository's `engines`):
  `pnpm ui:check` and `pnpm ui:docs` read TypeScript with Node's type stripping and stop with a
  clear line on older versions. The published `pxsig` package still runs on Node 20.
- `pxsig dashboard build` writes to the project's `node_modules/.cache/pxsig/dashboard` by default
  (where serve looks) and stamps the folder with `pxsig-build.json`.
- **The dashboard has one top bar.** The design system's `Navbar` replaces the header and the
  section tabs: the report's name, the sections as links (`#overview`, `#stories`, …, the same
  hashes as before, and Back and Forward now move between them), and the review button, project
  picker, connection, last check, theme and review status at the end. Sections that do not fit a
  narrow window move into the bar's More menu.
- **Section counts are badges.** Review Stories, Coverage and Accessibility show how many entries
  need a decision as an accent count after the label, and Runs shows its total in a neutral one.
  Each count is part of the link's accessible name ("Review Stories, 6 to review"), and nothing
  shows at zero. The start-review button keeps its count in its wording.
- **Toolbars line up.** Each toolbar sets one control size, so the Stories search and its selects
  share a height and their labels a line, and "1,024 of 1,024" sits on the controls' line as a
  summary that is announced as the filters change. The inspector's toolbar and the Coverage,
  Diagnostics and scenario rows follow the same rule.
- **Open in Storybook from the inspector.** A Storybook button beside the Pixel heading opens the
  entry's story in Storybook with the entry's globals (theme, colorway, preset), so an `@light`
  entry opens in the light theme. An interaction state, which only a check can set, is noted under
  the entry's id. Check
  rows now carry the entry's `globals`.

### Fixed

- **The hydrotik adapter drops two workarounds** now that the design system fixes them at the
  source: the Columns button is named by its text, and an inline count is separated from its label
  by a word break. The reference dashboard renders identically.
- **The dashboard passes axe** in every section and the open inspector, in both themes: section
  headings in order, accessible names that contain the visible text (story cards, copy-path buttons,
  counted section links), and labelled toolbar selects.

- **Removed stories no longer linger.** `pxsig serve` drops `check.json` rows whose entry is no
  longer in the manifest, on start, whenever the manifest is reloaded and after every check, so a
  story deleted on another branch stops showing as a stale new or failing entry.

## 0.2.5 - 2026-10-20

A fix for the render-error guard found by testing it against a real broken Storybook, and section
tabs that stay in reach.

### Fixed

- **Another page's Vite overlay no longer fails a story that rendered.** Vite sends a transform
  error to every page on the dev server, so while one story file failed to load, healthy stories
  rendering on other pages carried the same overlay and the whole run was refused as a setup
  error. The overlay now counts only when the story did not render; otherwise it is removed from
  the page, and any that arrives later is hidden from screenshots.

### Changed

- **The dashboard's section tabs stay pinned under the header** instead of scrolling away with
  the page.

## 0.2.4 - 2026-10-20

Render errors can no longer become baselines, and the inspector's Pixel panel holds still.

### Fixed

- **A Vite error overlay is a render error, not a design change.** When a module failed to load
  (a story file removed under a running Storybook, for example), every story showed Vite's
  import-error overlay. pxsig captured it as the story, reported each entry as changed, and let it
  be approved. The render check now recognises the overlay, with its message, and a preview that
  never started, so a run where most renders hit them is refused and nothing is recorded.
- **Nothing approves a failed render.** A render error used to keep the previous image and its
  comparison, so it showed as changed with an Approve button. It now carries only the error, the
  dashboard turns Approve off for it (button and `A`), and the server refuses the approval.
- **No approvals mid-check.** The server refuses to approve an entry that is queued or being
  re-checked, because its render on disk is not yet trimmed or compared.
- **Identical renders across many entries are the environment.** The engine records each render's
  hash. When five or more failing entries, and at least a tenth of the run, rendered the same
  image, they become errors ("identical render to N other failing entries"), the check and the
  server say so, and the run summary lists the groups.
- **The Pixel panel keeps its height under the pointer.** Three-digit coordinates wrapped the first
  row, pushing every section below it down; the cell and tile text now truncates instead.

## 0.2.3 - 2026-10-20

Two fixes for reviewing new stories: the inspector shows a new entry's render, and a running
server checks entries added after it started.

### Fixed

- **New entries show their render in the inspector.** An entry with no baseline yet opened to an
  empty stage, because the inspector needed both the baseline and the latest render. It now shows
  the latest render alone, labelled "Latest render (no baseline yet)", so a first render can be
  seen before it is approved. The Pixel panel says there is no baseline to compare against instead
  of asking for the local server.
- **A running server checks entries added after it started.** `pxsig manifest` while `pxsig serve`
  was up added the new stories to the manifest, but the server matched check requests against the
  manifest it had loaded, so a check of the new entries ran nothing ("checked 0"). The server now
  rereads the manifest when a check is requested.

## 0.2.2 - 2026-10-19

A dashboard pass (plainer copy in one translatable file, review sessions, accessibility decisions,
a Help tab), a real undo for approvals, and the first release published without an npm token:
every package goes out through trusted publishing (OIDC).

### Changed

- **Dashboard layout and copy.** Under the latest-check cards, the Overview lists open items
  (changed, new, rejected, render errors, coverage errors, new a11y violations, flaky), each with a
  link. The Duration card shows the rendering time beside the total. Gate settings, status
  definitions, keyboard shortcuts and commands move to a new Help tab; Scenarios, Calibration and
  Performance merge into one Diagnostics tab (old links still work); Stories, Integrity and History
  are labelled Review, Coverage and Runs. Coverage badges show titles instead of raw codes. The
  wording throughout is plainer.
- **Dashboard copy is in one file**, `packages/dashboard/src/copy/en.json`, read through a typed
  `t()` helper with placeholders and plural forms, so the dashboard can be translated.
- **Review sessions in the dashboard.** "Review N changes" (header, Overview, Review tab) opens the
  inspector on the first undecided entry of a queue, largest change first; changed entries and new
  ones (a first baseline) are separate queues. A progress bar counts decisions, and a summary at the
  end lists what was approved and rejected with the next step for each. A rejected entry shows the
  command to re-check it. The Review grid groups cards by component and marks each card's status
  on its edge.
- **Accessibility decisions.** Entries whose only issue is new axe violations have their own review
  queue: Accept puts the violations on the entry's accepted list, Reject marks them for a fix, and
  Undo restores the previous list. The same controls are in the inspector's Accessibility panel.
  Accepts and undos are logged in `<store>/a11y-decisions.ndjson`; decisions are kept in
  `reports/a11y-review.json` until the entry's next check (`POST /__pxsig/a11y-accept`,
  `a11y-reject`, `a11y-unreview`). Approving a visual change still accepts the render's violations,
  and its button now says how many ("Approve · accepts 1 new a11y violation").
- **`pxsig_review` takes `a11y-accept`, `a11y-reject` and `a11y-unreview`** under the same
  explicit-confirm rule, and `pxsig_a11y` reports each entry's accessibility decision.
- **Clickable cards say what they do**: a small icon in the top-right corner. A down-left arrow
  filters the current view (the Coverage count cards filter the component table); an up-right
  arrow goes somewhere else: another tab, the inspector or a review session (explained on Help). The grouped Review grid
  sits each component's cards on an alternating band.
- **Accessibility state is spelled out.** The inspector's Accessibility panel opens with one line
  ("All on this entry's accepted list. Nothing to approve." or "1 new violation…" with Accept /
  Reject), and each violation is marked New or Accepted. The Accessibility tab says how to accept
  new violations, starts the review, and counts accepted entries per rule. "Accepted list" replaces
  "a11y baseline" in the dashboard.
- **Unaccept.** An accepted violation in the inspector has an Unaccept button that takes the rule
  off the entry's accepted list; the report shows it as new at once and it can be accepted again
  (`POST /__pxsig/a11y-unaccept {id, rule?}`, `pxsig_review` action `a11y-unaccept` with `rule`;
  logged). The Accessibility tab's rules table leads with a status (N new / Accepted) and greys out
  rules every entry has accepted.
- **No layout shift in the pixel readout.** It keeps the same rows with or without a pointer over
  the image, so the panels below it no longer move.
- **Files: "Copy path"** replaces the icon-only copy control, which read like a second "open" link.
- **Help** explains how the page is organised, and each section sits beside a drawing of the
  dashboard or the inspector: pointing at a row highlights where it appears. New sections cover the
  inspector and accessibility checks. The Review tab is "Review Stories".
- **Integrity headline wording**: "N components with errors: …", "No errors; N components with
  warnings", "No issues".
- **GitHub Actions run on Node 24.** The CI and release workflows, and the example in `docs/ci.md`,
  use `actions/checkout@v7`, `actions/setup-node@v7`, `actions/upload-artifact@v7`,
  `actions/download-artifact@v8`, `actions/cache@v6` and `pnpm/action-setup@v6`.

### Fixed

- **Undo in the dashboard now undoes.** Clearing an approval (`POST /__pxsig/unreview`, the
  inspector's Undo, `pxsig_review` with `unreview`) restores the baseline it replaced from that
  approval's snapshot (a first baseline moves to trash/) and its a11y baseline, and logs the undo.
  It used to clear only the mark and leave the new baseline in place. `undo()` takes `ids` to
  restore part of a batch.
- **No broken images for passing entries.** The engine writes signature images and the diff page
  only for entries that fail the gate; the inspector now says so instead of showing empty images and
  dead links.
- **Inspector shortcuts after a click.** A, R and the arrow keys worked only while focus stayed
  inside the inspector; after Undo or Approve removed the focused button they did nothing.
- **The Storybook addon registered its panel twice** when listed by name
  (`addons: ['@pxsig/storybook-addon']`): Storybook loads both a package's `./manager` export and its
  preset, and the preset already adds the manager. The `./manager` export is gone.
- **Release re-runs.** `Publish pxsig` skips a version that is already published, like the other
  packages, so a re-run after a partial release (or a dry run of a released version) passes.

## 0.2.1 - 2026-10-19

### Fixed

- **`@pxsig/storybook-addon` is published.** Its `package.json` had no `repository`, so npm refused
  the 0.2.0 upload (provenance must match the repository). This is the addon's first release.

## 0.2.0 - 2026-10-19

The first public release.

### Added

- **Workspaces and projects.** `pxsig.workspace.json` lists the packages under test in a monorepo;
  a single package needs only `pxsig.config.json`. Every surface finds the workspace by walking up
  (never past `.git`) and picks a project by name, folder or current directory.
- **Per-project stores.** Each project keeps its manifest, baselines, approvals and a11y baseline in
  `<package>/.pxsig/`, with run output git-ignored by the store's own `.gitignore`. Optional
  `colocated` layout puts baselines in `__pxsig__/` beside the stories.
- **The `.psig` baseline.** One file per entry holds the spec v1 record, the raw signature bytes
  and the baseline image, each section with a sha256. `pxsig cat` shows its header, and works as
  git's textconv for `*.psig`.
- **Layered configuration** with JSON Schemas: story parameters, CLI flags, environment, project
  config, workspace defaults, built-in defaults. `$workspace/` paths. `pxsig config` prints the
  result.
- **New commands:** `pxsig init`, `projects`, `config`, `manifest`, `migrate`, `cat`.
- **Manifest v2:** entries only (story x mode x interaction state); settings come from config.
  Suites for extra mode sets (`manifest.<suite>.json`).
- **Modes** with `extends`, per-mode browser (`chromium`, `firefox`, `webkit`) and viewport.
- **`affects`**: workspace dependencies' sources select every entry automatically.
- **`capture.waitFor`**: per-selector waits for content that animates in script.
- **One server for every project**, with routes under `/p/<project>/`, a project switcher in the
  dashboard, and `server.json` so the CLI, the MCP server and the Storybook addon find it.
- **MCP:** a `project` argument on every tool, and `pxsig_projects`.
- **Storybook addon** as `@pxsig/storybook-addon`, finding the server from Storybook's config folder.
- **Engine binary commands** `pack`, `cat` and `attach`.
- **Doctor setup codes** `project-unlisted`, `project-missing` and `version-skew`.
- **Migration** of a pre-0.2 store, with verification against the old baselines.

### Changed

- Integrity reads baseline images from the `.psig` files; `restore-baseline-image` adds an image to
  a `.psig` with `pxsig attach`, only when the latest render passes the gate, and never changes
  the signature.
- Playwright and axe-core are resolved through Node from the project and the workspace root.
- Configuration keys: `pixelsRoot` and `pixelsDir` became `store.dir` and `store.layout`;
  `affectsAll` became `affects`.

- **Store lock.** One writer per store: `<store>/reports/.lock` (pid, start time, host, command),
  taken by `check --full`, `approve undo` / `verify --adopt`, `migrate --apply`,
  `doctor --repair --apply`, and held by the server for every project it serves. A full check
  against a served project is queued on the server; a dead holder's lock is taken over.
- **`storybook.staticDir`** is implemented: with no Storybook at `storybook.url`, `check --full`,
  `manifest` and the server serve the build themselves on a free port. `--storybook-static` sets it
  for one run.
- **Config flags** (`--storybook-url`, `--storybook-static`, `--storybook-config`, `--grid`,
  `--min-cell-px`, `--settle-ms`) are the top config layer, and `pxsig config` shows the layer that
  set each key.
- **Several projects:** `--all` runs `status`, `list`, `stale`, `a11y`, `history` and `doctor`
  over every project, and they do so by default when no project is chosen; rows carry the project.
  `--workspace` works for every command.
- **`approve plan --new`** plans first baselines (with `--first-baselines` or `--allow-shape`).
- **`approve undo` across machines:** without the local snapshot, it restores from git, only when
  the file's bytes match the sha256 logged as `before`. First baselines are undone by moving them
  to `trash/`.
- **Integrity codes** `legacy-format` (a `.pxsig.json` baseline, with the repair `convert-legacy`
  to `.psig`) and `skipped-unaffected` (left out of a `--since` run with no earlier result).
- **Colocated `.gitattributes`:** `init` and `migrate` add `*.psig binary diff=psig` to the root
  `.gitattributes` for colocated baselines.
- **Release workflow** for tags `v*`: the binary for five platforms as `@pxsig/cli-<platform>-<arch>`
  optional dependencies, published with provenance (see docs/releasing.md).

### Fixed

- Gate precedence: the `PXSIG_*` gate variables and gate flags no longer override a story's
  `parameters.pxsig.gate`. The order is story > flags > environment > project config > defaults.
- Workspace `defaults` paths resolve against the workspace root, as documented.
- Mode `extends` chains resolve through any number of levels; cycles are reported.
- `doctor --fail-on info` no longer fails on `ok`, `excluded` or `drift`.
- `--markdown` is a switch (it took the next word as its value); `pxsig report` errors exit 2;
  every setup error exits 2 instead of printing a stack.
- `check --full` against a project in a multi-project workspace without `--project` refuses
  clearly; `approve` uses the chosen project for its lookups.

### Not yet

- Encryption of `.psig` files (the header field is reserved).
- Published npm packages (the release workflow exists; nothing has been published).
