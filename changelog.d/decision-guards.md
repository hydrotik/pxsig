### Breaking changes

- **The repairs that write baseline files need a person.** `restore-baseline-image` and
  `convert-legacy` write `.psig` files, so they now run only for the dashboard's **Run safe
  repairs** (with the dashboard link) or `pxsig doctor --repair --apply` run by a person at a
  terminal (stdin and stdout a terminal, `CI` not set, no assistant's marker). Anywhere else (the
  MCP's `pxsig_doctor`, CI, a script, `POST /__pxsig/repair` without the link's cookie or the CLI's
  token) they are planned blocked with the reason, and the other steps run. Naming one in `--only`
  with `--apply` exits 3 in the CLI, and `pxsig_doctor` refuses it with an error; the server
  answers 403 to a request with `apply: true` whose `only` names one
  ([integrity.md](../docs/integrity.md#repairs)).
  To update: run `pxsig doctor --repair --apply` yourself in a terminal, or use Run safe repairs in
  the dashboard, for missing baseline images and legacy baselines. Until a person does,
  `missing-baseline-image` (an error) stays, so `pxsig doctor --ci` in CI fails on it where a CI
  repair used to restore the image. A CI job that ran the repairs still registers and re-checks;
  drop `restore-baseline-image` and `convert-legacy` from any `--only`.
- **A project's Storybook may post only a check.** From a served project's Storybook origin the
  server now accepts `POST /__pxsig/check` and refuses every other write (403, "cross-origin"), and
  the dashboard link's cookie counts only on a request from the server's own origin. Before, a
  Storybook page could post any write that is not a decision (repairs, React runs, Measure
  renders, Cancel), and, as the browser sends the cookie to another port of the same host, run them
  as the dashboard: including the repairs that write baseline files.
  To update: nothing to do for the Storybook addon, which posts only checks.
- **`POST /__pxsig/approve` refuses a `kind` it does not know.** `kind`, when sent, is `colour`,
  `shape` or `masks` (what `pxsig approve apply` sends); any other value is refused (400). Before,
  any text up to 16 characters was logged as the line's kind, and `kind: "record-repair"` made a
  person's approval read as a record repair (not a review).
  To update: nothing to do for the dashboard and `pxsig approve apply`; a script that posts its own
  `kind` sends one of the three, or none.
- **`POST /__pxsig/a11y-unaccept` refuses a `rule` that is not a rule id.** A `rule` with nothing
  left once characters other than letters, digits, `_` and `-` are dropped (or one that is not a
  string) is refused (400, "bad rule"). Before, it took every rule off the entry's accepted list.
  To update: nothing to do for the dashboard; a script leaves `rule` out to take every rule off.
- **`POST /__pxsig/a11y-prune` takes the CLI's token only.** The dashboard has no prune; a request
  with the dashboard link's cookie is now refused (403), as docs/server.md already said.
  To update: nothing to do: `pxsig a11y --prune` sends the CLI's token.
- **CORS headers only on the routes the Storybook addon uses.** A served project's Storybook gets
  CORS headers on `GET /__pxsig/status`, `GET /__pxsig/events` and `POST /__pxsig/check` only, and
  its event stream carries no `rejection` events and only `project` and `id` on `review` events.
  Before, every route answered it, so a Storybook page could read `/__pxsig/data`, reviewers'
  reasons included ([server.md](../docs/server.md#guards)).
  To update: nothing to do for the Storybook addon; a Storybook page that read other routes reads
  them from the dashboard instead.

### Behaviour changes

- **`pxsig_review` sends a repeated id once, and its refusal names the id.** The server's refusal
  now reads `<id>: <why>`, with the ids done before it.
  To update: nothing to do.
- **An open rejection records `person: true` once a person rejects** (with or without a reason, in
  the store's `reports/rejections.json`). A record written before it has no such field and is read
  as before.
  To update: nothing to do.
- **An assistant's refusals about an accept name the dashboard only.** "clearing an accept needs a
  person" and "rejecting an accept needs a person" now end "use the dashboard": accepting has no
  terminal command.
  To update: nothing to do.

### Fixed

- **An assistant could push a person's reason out of an open rejection, then clear it.** A
  rejection keeps 20 reasons; 20 rejects of one entry through the MCP server dropped the person's
  reason from them, after which an MCP unreview cleared the person's rejection. The person's
  newest reason is now always among the 20 kept, and a rejection a person made stays a person's,
  so the MCP's unreview of it is refused (403).
- **An assistant could replace a person's approval or accept with its rejection, then remove it.**
  The MCP's `reject` replaced the entry's approval record in `review.json` (and `a11y-reject` an
  accept's record in `a11y-review.json`, with the `before` list the accept's undo restores), and
  its unreview then removed that record: the baseline, `a11y.json` and the approval log were
  untouched, but the entry showed as waiting for a decision again and lost its one-click undo.
  Both are now refused (403, "rejecting an approval needs a person: …", "rejecting an accept needs
  a person: use the dashboard").
- **Undoing an approval could overwrite a baseline changed since.** `pxsig approve undo` and the
  dashboard's undo restored the snapshot over a baseline file written after the approval (outside
  pxsig). An entry whose baseline is neither the bytes the batch approved nor the ones it replaced
  is now refused ("the baseline changed after this batch: not restoring it"), and the dashboard's
  undo answers 409, as docs/server.md said. A snapshot whose batch logged no line for the entry is
  restored only as an approval a crash cut short (the snapshot holds the bytes the log last
  approved) or when the baseline file is gone; otherwise it is refused ("no approval was logged
  for it in this batch: not restoring it").
