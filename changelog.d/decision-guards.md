### Breaking changes

- **The repairs that write baseline files need a person.** `restore-baseline-image` and
  `convert-legacy` write `.psig` files, so they now run only for the dashboard's **Run safe
  repairs** (with the dashboard link) or `pxsig doctor --repair --apply` run by a person at a
  terminal (stdin and stdout a terminal, `CI` not set, no assistant's marker). Anywhere else (the
  MCP's `pxsig_doctor`, CI, a script without the CLI's token, `POST /__pxsig/repair` without the
  link's cookie or the CLI's token) they are planned blocked with the reason, and the other steps
  run. Naming one in `--only` with `--apply` exits 3 in the CLI, and `pxsig_doctor` refuses it
  with an error; the server answers 403 to a request with `apply: true` whose `only` names one
  ([integrity.md](../docs/integrity.md#repairs)).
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

### Behaviour changes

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

### Fixed

- **An undo could overwrite a baseline changed since its approval** (see Breaking changes).
- **A decision made during a server check could bring back a record the check dropped.** The
  check's write of `review.json` and `a11y-review.json` now waits for the decisions before it, as
  the decisions do for each other; an approval of another entry awaiting its capture wrote back the
  records it had read.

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
  now, and its event stream carries no reasons ([server.md](../docs/server.md#guards)).
- **A baseline write's `kind` could change how its review is counted.** `pxsig doctor` reads a
  line with `kind: "record-repair"` as a record repair: not a review, and carrying the review state
  of the bytes it replaced. Through `POST /__pxsig/approve` it made a person's approval read as not
  a review; through `pxsig check --update --kind record-repair`, a bulk write took the state of the
  baseline it replaced, so it could read as reviewed. Both are refused now.
