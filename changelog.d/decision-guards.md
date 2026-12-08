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
  end "needs a person: use the dashboard": no terminal command rejects, clears a rejection, or
  accepts one entry's violations (`pxsig check --full --update` rewrites the accepted lists in
  bulk). "clearing an approval" still names `pxsig approve` too.
  To update: nothing to do: the refusal text only.

### Fixed

- **An undo could overwrite a baseline changed since its approval** (see Breaking changes).

### Security

- **An assistant could push a person's reason out of an open rejection, then clear it.** A
  rejection keeps 20 reasons; 20 rejects of one entry through the MCP server dropped the person's
  reason from them, after which an MCP unreview cleared the person's rejection. A person's newest
  note and newest reason (a re-reject may carry none) now always stay among the 20 kept, and a
  rejection a person made stays a person's, so the MCP's unreview of it is refused (403).
- **An assistant could replace a person's approval or accept with its rejection, then remove it.**
  The MCP's `reject` replaced the entry's approval record in `review.json` (and `a11y-reject` an
  accept's record in `a11y-review.json`, with the `before` list the accept's undo restores), and
  its unreview then removed that record: the baseline, `a11y.json` and the approval log were
  untouched, but the entry showed as waiting for a decision again and lost its one-click undo.
  Both rejects are now refused.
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
