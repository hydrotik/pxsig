# Security

## Reporting a vulnerability

Please report security problems privately, through GitHub's private vulnerability reporting on
the repository: <https://github.com/hydrotik/pxsig/security/advisories/new>. Do not open a public
issue.

Include what you found, how to reproduce it, and what an attacker could do with it. We will
acknowledge the report, keep you informed, and credit you in the advisory unless you prefer not
to be named.

## Supported versions

pxsig is at 0.x. Fixes go into the latest release only.

## Verifying a download

Every release from 0.4.0 on carries, on its GitHub release page, a `SHA256SUMS` file, a provenance
attestation for each file, and CycloneDX SBOMs (`pxsig-npm.cdx.json` for what installing the npm
package brings in, `pxsig-engine.cdx.json` for the Rust crates in the binary). The attestation is
GitHub's signed record of the workflow run and commit that built the file. The binaries are not
code-signed. The commands are in [docs/releasing.md](docs/releasing.md#verifying-a-release).

## How pxsig is meant to run

pxsig is a developer and CI tool. It runs on your machine or your runner, against your own
Storybook.

- **The server binds to `127.0.0.1` only.** It is not reachable from other machines.
- **It refuses cross-origin writes.** A POST that carries an `Origin` header is accepted only from
  the server's own origin or, for a check only, from a served project's Storybook origin. A page on
  any other site cannot approve, reject or start checks, and a Storybook page can only start
  checks: the dashboard link's cookie counts only on a request from the server's own origin. CORS
  headers are sent only to those Storybook origins, and only on the routes the Storybook addon uses
  (the statuses, the event stream, a check): a Storybook page cannot read the reviewers' reasons.
- **Decisions through the server need the dashboard link or a token.** Approve, reject, mark
  reviewed, unreview and the accessibility decisions need either the dashboard link (a one-time link
  `pxsig serve` prints for a person at a terminal, traded by the page for a cookie scripts cannot
  read; no token is ever in a page) or one of the random tokens the server makes when it starts, in
  a file only your user can read (`node_modules/.cache/pxsig/serve-<port>.token`; on Windows in the
  user's own `%LOCALAPPDATA%\pxsig\tokens\<workspace>\`, with no permission change), which `pxsig
  approve apply` reads after its person-at-a-terminal check. An agent or a script posting to the
  server is refused. The token used, not the request, sets `via` in the approval log. A second file
  token (`serve-<port>.mcp.token`) lets the MCP server reject entries and clear rejections, nothing
  else: never a rejection a person made or gave a reason for, and never a reject over a person's
  approval, review or accept on record. A re-check, which needs no token, keeps that record while
  the entry's baseline still holds the approved bytes and the new render passes against them (for an
  accept: `a11y.json` holds its list and axe found nothing off it). An approval goes when the render
  fails, is flaky (passed on a retry) or errors; an accept goes when the render errors or has a
  violation off its list; a check without accessibility results leaves it. A re-check that drops the
  record (for an approval a failing, flaky or erroring render; for an accept a render error or a
  violation off its list) can be caused by the MCP: a check, the MCP's `pxsig_check` included,
  renders `storybook.staticDir` when nothing answers at `storybook.url`, and that build may be
  stale; a story may also render differently between runs. After that the MCP's reject is accepted.
  The baseline, `a11y.json` and the approval log stay; `pxsig approve undo <batch>` restores the old
  baseline (with the server stopped: it takes the store's lock), and an accept's list stays until a
  person changes it (the dashboard's unaccept, `pxsig a11y --prune`). This is a guard, not
  authentication: a process running as you can read that file, as it could edit the baselines
  directly. Checks need no token, nor do the repairs that write no baseline file; the repairs that
  write one (restoring a missing baseline image, converting a legacy baseline) need the dashboard
  link or the CLI's token.
- **A record repair approves no change, and needs a person.** `pxsig approve repair-records --yes`
  (a person at a terminal) or the dashboard's record repair (Repair on Review Stories' Records to repair, with the dashboard
  link) writes a
  baseline's record again from the image already in it, only for an entry whose record and image
  differ, whose latest render is that image pixel for pixel and passes the record under every rule
  but colour, and that only `pxsig migrate` approved. It never writes an image, masks, thresholds or
  config; each write is snapshotted and logged (`kind: "record-repair"`, with the record's sha256
  before and after), and `pxsig approve verify` fails a line whose record does not match its
  image. It is not a review: the entry stays unreviewed.
- **Writes from another site are refused, and so are hosts that are not loopback.** A POST whose
  `Sec-Fetch-Site` is not `same-origin` is treated like a foreign `Origin`, and a request whose
  `Host` is not 127.0.0.1, localhost or [::1] is refused (DNS rebinding).
- **Requests without an `Origin` header can check, and run the repairs that write no baseline
  file.** Any process on the same machine can start checks, as it could run them directly.
- **Approvals need a person.** Bulk approval, `check --update` and `a11y --prune` are refused when output is
  piped, in CI, or under a coding assistant's marker ([docs/agents.md](docs/agents.md)), and ask
  for a typed phrase. A marker is a hint, not proof: some assistants set none, and any process can
  set or unset one. The guarantee is the reviewed pull request that commits the baselines; every
  log line written under a marker names the assistant (`agent`). No MCP tool can approve or
  accept a baseline or an accessibility violation: `pxsig_status`, `pxsig_projects`, `pxsig_list`,
  `pxsig_entry`, `pxsig_rejected`, `pxsig_history`, `pxsig_a11y`, `pxsig_affected`, `pxsig_stale`, `pxsig_help`,
  `pxsig_setup_plan` read; `pxsig_gate_report` writes a gate report (text, one image, report.json) to the store's
  git-ignored `reports/gate-report/<id>/` and posts nothing; `pxsig_react` reads, or runs the React Compiler analysis (no browser, alerts only); `pxsig_check` re-renders; `pxsig_doctor` runs the safe repairs that write no baseline file
  (registering stories, re-checks: the ones that add a missing image to a `.psig` or convert a
  legacy baseline are left to a person), and never repairs a baseline record; `pxsig_review` marks rejections and clears the rejections an assistant made, and refuses either
  without `confirm: true`. Every
  approval is logged with hashes and the pxsig version, and can be undone. The approval log is not
  signed, and holds no personal data (since 0.7.6 `approvals.identity` is no longer read):
  the commit that adds a line and the pull request say who approved (`pxsig approve log --trace`
  points at both, and shows no names). In CI, `pxsig approve verify` fails a baseline with no log
  line, or one whose bytes differ from it, and with `--since` a log that was rewritten rather than
  appended to ([docs/required-checks.md](docs/required-checks.md)).
- **The renderer loads your Storybook** in a real browser. Treat the stories you render like any
  code you run.

## What package scanners report

Supply-chain scanners (Socket, npm audit signatures, OpenSSF Scorecard and others) list what a
package can do. Each capability below is real; this is where it is in the code and what bounds it.

| Capability                | Where                                                                                                                                                                                                                                                                                                                                                                                                                                             | Bounds                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Starts programs           | `src/lib/spawn.mjs`, the only module in pxsig or the Storybook addon that imports `node:child_process`; the addon starts `pxsig snapshot` through it (`pxsig/spawn`), on `storybook build` only                                                                                                                                                                                                                                                   | A fixed list per OS (node, the engine, git, ps, osascript/open, xdg-open, fc-list, pbcopy, wl-copy and xclip for `pxsig serve --link --copy` only, docker for `pxsig browser` only), never through a shell; anything else is refused ([docs/platforms.md](docs/platforms.md#programs-pxsig-starts)). `spawn.test.mjs` fails if any other module of either package imports it                               |
| Network: a server         | `src/serve.mjs`, `src/serve/`, `src/lib/static.mjs` (a built Storybook, on a free port, when the configured one is not running), `src/dashboard-check/server.mjs` (`pxsig dashboard check`: one scenario's sample data, on a port the OS picks, closed after it)                                                                                                                                                                                  | Each binds `127.0.0.1` only. The pxsig server (`src/serve.mjs`, `src/serve/`) also refuses hosts that are not loopback and foreign origins (above)                                                                                                                                                                                                                                                         |
| Network: requests         | `fetch` in `src/approve/plan.mjs`, `src/check/via-server.mjs`, `src/cli/` (`check.mjs`, `doctor.mjs`, `tools.mjs`, `a11y-prune.mjs`), `src/tools/context.mjs`, `src/lib/repair/apply.mjs`; the addon's panel (`storybook-addon/manager.mjs`, `panel-store.mjs`): the pxsig server's status and checks, and `pxsig-snapshot.json` from its own Storybook                                                                                           | Only to the pxsig server: `http://127.0.0.1:<port>` by default (`serverUrlFor` in `src/lib/workspace.mjs`), or the address in `PXSIG_URL` when a person sets one; the addon's panel tries the addresses its preset found and one set in the browser's `pxsig-server` local storage, and reads the snapshot from the Storybook it runs in. pxsig sends nothing anywhere else: no telemetry, no update check |
| URL strings               | the `127.0.0.1` defaults; SARIF output's rule links and schema (`src/lib/sarif.mjs`)                                                                                                                                                                                                                                                                                                                                                              | Written into reports, never fetched                                                                                                                                                                                                                                                                                                                                                                        |
| Environment variables     | `PXSIG_*` settings, CI and the coding-assistant markers (`src/lib/agents.mjs`), the OS's folder variables                                                                                                                                                                                                                                                                                                                                         | Read only. `USER`/`USERNAME` are not read for any log (`approvals.identity` is no longer read)                                                                                                                                                                                                                                                                                                             |
| Filesystem                | the store, `node_modules/.cache/pxsig/`, the per-machine folder (`src/lib/machine.mjs`)                                                                                                                                                                                                                                                                                                                                                           | Writes stay in the project, its store, that folder and the OS temp folder; the doctor's repairs (`src/lib/repair.mjs`) change no signature, and their JS writes refuse baseline files (`guardWrite`): only the engine adds a missing image or converts a legacy baseline, after the render passes the gate                                                                                                 |
| Dynamic import            | `src/lib/capture/browser.mjs` and `src/tools/preflight.mjs` (the project's own Playwright), `src/lib/react/worker.mjs` (the project's own Babel and React Compiler), `src/dashboard.mjs` (a custom dashboard adapter the project names), `src/dashboard.mjs`, `src/dashboard-check.mjs` and `src/dashboard-parity.mjs` (the build files of pxsig's own dashboard source), `bin/pxsig.mjs` (the workspace's own pxsig install, which runs instead) | Paths resolved from the project's install or its config, never from the network                                                                                                                                                                                                                                                                                                                            |
| Code evaluated at runtime | none in pxsig's code                                                                                                                                                                                                                                                                                                                                                                                                                              | axe-core's own bundle is added to the rendered page with Playwright's `addScriptTag`; token overrides in the research tools are fixed transforms, not code                                                                                                                                                                                                                                                 |
| Native binaries           | `@pxsig/cli-<platform>-<arch>`, the Rust engine                                                                                                                                                                                                                                                                                                                                                                                                   | Built by the release workflow from this repository, with checksums and provenance attestations ([Verifying a download](#verifying-a-download))                                                                                                                                                                                                                                                             |
| Bundled web page          | `dist/dashboard/classic/assets/app.js` (one classic script: served, and copied into a static report)                                                                                                                                                                                                                                                                                                                                              | Every file unminified, so it reads as code; built locally from the design system and attached to the release; the SBOM names the file each bundled package is in (docs/releasing.md)                                                                                                                                                                                                                       |
| Install scripts           | none                                                                                                                                                                                                                                                                                                                                                                                                                                              | The published `package.json` files carry no `scripts` (`scripts/pack-manifest.mjs`)                                                                                                                                                                                                                                                                                                                        |

## Baselines

`.psig` files are not encrypted. The header reserves an `encryption` field, but encryption is not
implemented. Anyone who can read the repository can read the baseline images.
