# MCP server

`pxsig mcp` runs a Model Context Protocol server on stdio. It gives an agent the same answers as
the CLI: status, entries with their images, re-checks and integrity. It works on the workspace it
starts in (or `PXSIG_WORKSPACE`).

## Registering

Start the server with the local install, from the repository root:

```bash
node node_modules/pxsig/bin/pxsig.mjs mcp
```

No `npx` (it fetches from the registry when pxsig is not installed), no Windows `.cmd` shim (a
client that starts programs without a shell cannot run one), no network. `npx pxsig mcp` keeps
working.

Each assistant keeps the entry in its own file. With Claude Code, in the repository's `.mcp.json`:

```json
{
  "mcpServers": {
    "pxsig": { "command": "node", "args": ["node_modules/pxsig/bin/pxsig.mjs", "mcp"] }
  }
}
```

| Assistant                   | `pxsig setup --assistant` | Project file                              | Key                   |
| --------------------------- | ------------------------- | ----------------------------------------- | --------------------- |
| VS Code with GitHub Copilot | `vscode`                  | `.vscode/mcp.json`                        | `servers`             |
| GitHub Copilot CLI          | `copilot-cli`             | `.github/mcp.json`                        | `mcpServers`          |
| Claude Code                 | `claude-code`             | `.mcp.json`                               | `mcpServers`          |
| Cursor                      | `cursor`                  | `.cursor/mcp.json`                        | `mcpServers`          |
| Windsurf (Devin Desktop)    | `windsurf`                | none: the home folder's `mcp_config.json` | `mcpServers`          |
| Gemini CLI                  | `gemini-cli`              | `.gemini/settings.json`                   | `mcpServers`          |
| OpenAI Codex CLI            | `codex`                   | `.codex/config.toml`                      | `[mcp_servers.pxsig]` |
| Cline                       | `cline`                   | none: Cline's own settings file           | `mcpServers`          |
| Roo Code                    | `roo-code`                | `.roo/mcp.json`                           | `mcpServers`          |
| Continue                    | `continue`                | `.continue/mcpServers/pxsig.yaml`         | `mcpServers`          |
| Zed                         | `zed`                     | `.zed/settings.json`                      | `context_servers`     |

`pxsig setup --assistant <name> --print` prints the entry for this repository, the policy that can
turn MCP off on a managed machine, and the instruction for the assistant not to approve.
`pxsig setup` (a person at a terminal) creates the project file and the instruction file on a typed
yes, each only when it does not exist. Every recipe is in [agents.md](agents.md#recipes).

Any MCP client that launches a stdio server works the same way. Start it from the repository root,
or set `PXSIG_WORKSPACE` in its environment.

**When a policy turns MCP off,** pxsig is unaffected: the CLI gives the same answers, in plain
Markdown when an assistant runs it (`pxsig status`, `pxsig list`, `pxsig entry <id>`).

## Where answers come from

1. Each project's `<store>/reports/check.json`, `review.json` and `history.ndjson`, and the open
   rejections (`rejections.json`, `rejections.ndjson` and the packets in `rejected/`). Every
   producer writes them, so reading never needs the server.
2. The pxsig server, when it is running: whether a check is running, and the actions that need its
   warm browsers and engine (re-check, reject).
3. Without the server, `pxsig_check` runs a check of the selected entries itself (slower), and
   review actions are refused.

## Tools

Every tool but `pxsig_projects`, `pxsig_help` and `pxsig_setup_plan` takes an optional `project`. With several projects
in the workspace it is required; `pxsig_projects` lists them.

| Tool                | Arguments                                                                                                                                                                                                                                     | Returns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pxsig_projects`    | none                                                                                                                                                                                                                                          | The projects: name, folder, Storybook URL, entry count, integrity headline; `workspace`, the workspace folder's name                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `pxsig_status`      | `project`                                                                                                                                                                                                                                     | When the report was written, counts per state, accessibility totals, most changed components, server state, files edited since the report, `approvals.level`, and `env` (`current`: the environments of the last renders; `mismatched`: entries whose baseline came from another one). With warn mode in the config, `enforcement`: each gate's setting, `warnUntil` and the readiness tally; no tool can change a gate. `openRejections`: how many rejections are open, and with any, `hint` names `pxsig_rejected`. `unreviewed`: the baselines no person approved (the count, the review queue, the ones written since it closed, the next ids; nothing fails on them). `runtime`: `{ errors, warnings }`, of the entries checked (skipped ones left out), the entries whose page had a runtime error while it rendered (they fail the check unless the `runtime` gate is on warn or off) and those with warnings only ([spec.md](spec.md#runtime-signals)). Also `fullCheckAt`, `modes` and `problems` (how many entries are in a problem state). Start here.                                                                                                     |
| `pxsig_list`        | `project`, `state` (`problems` default, `changed`, `new`, `error`, `flaky`, `rejected`, `approved`, `drift`, `pass`, `skipped`, `a11y`, `all`), `text` (`copy`, `copy-reflow`, `moved`, `restyled`, `any`), `component`, `mode`, `limit` (50) | Entries with metrics and gate reasons, and their text labels: `textKind` and `textSummary`, or `textState` and `textSummary` when text was not compared ([text labels](#text-labels)). `text` keeps one text kind (`any`: any text change); with `text` and no `state`, every state is searched. A rejected entry carries its reason (`note`); a changed entry whose rejection is still open carries `rejectedBefore: true` and the reason. With masks, `masksBlocked`, `masksChanged`, `masksCoverage` and `masksLarge` ([masks](#masks))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `pxsig_entry`       | `project`, `id` (required), `images` (`baseline`, `current`, `diff`, `crops`; default the first three)                                                                                                                                        | One entry in full, with the images inline. Images over about 1.5 MB are replaced by their path. Includes `env`, `baselineEnv`, `envMatch` (`same`, `compatible`, `mismatch`, `unknown`) and `envDiff` ([configuration.md](configuration.md#env)), with `envFontsUsed` when the render drew other faces than its baseline's (`fonts.used`) and `envLine`, the mismatch as one sentence, and `renders` when React renders were counted ([spec.md](spec.md)). With text labels, `textDiff` (the check row's, in full) and `textLines` (one sentence per change) ([text labels](#text-labels)). `rejection`: the open rejection, as `pxsig_rejected` gives it, or null (`a11yRejection` when its violations were rejected); `images` with `crops` adds the crops. With masks, `masks`, `masksBaseline` and `maskWarnings` ([masks](#masks)). `runtime` when the page said something while the story rendered: `errors` and `warnings` (`{ source, message }`, first lines, the home and workspace folders as `~` and `<workspace>`, URLs, absolute paths and local hosts reduced as spec.md says), `more`, `longTasks` and `unread` ([spec.md](spec.md#runtime-signals)). |
| `pxsig_rejected`    | `project`, `ids`, `kind` (`visual`, `a11y`, `all` default), `images` (`none` default, `crops`, `full`), `closed` (false), `limit` (5)                                                                                                         | The open rejections, read before a visual fix ([rejections](#rejections)): each with its reasons, the checks since, the metrics, the changed regions and their crops, the packet folder, `prompt` and `next` (the re-check command), and `next` for all of them. Crops are file references unless `images` asks for them inline. `closed: true`: the last closed rejections, from the log, text only. Read-only; needs no server.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `pxsig_gate_report` | `project`, `id` (required), `full` (false), `keepId` (false), `noImage` (false)                                                                                                                                                               | A gate report for an issue on hydrotik/pxsig when the gate got the entry wrong ([gate-issues.md](gate-issues.md)): writes the text, one image (baseline, render and diff, cropped to the changed regions; `full`: the whole capture) or with `noImage` the changed regions and their average colors, to the store's `reports/gate-report/<id>/`, and returns `project`, `id`, `store` (relative to the workspace), `text`, `folder` and `files` (relative to the store), `image`, `url` (the prefilled issue form), `trimmed` and `note`. The story id is `entry-1` unless `keepId`. Never posts anything: ask the person before anything is posted publicly.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `pxsig_a11y`        | `project`, `only_new`, `component`, `limit` (50), `prune_plan`, and with it `mode`, `ids`                                                                                                                                                     | axe violations per entry, with each entry's accessibility decision (`accepted`, `rejected` or null) since its last check. With `prune_plan: true`: every accepted rule as `prunable`, `still-fires`, `stale` or `not-covered`, read-only (what `pxsig a11y --prune --dry-run` prints); removing them is a person's, in a terminal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `pxsig_affected`    | `project`, `files` or `since`                                                                                                                                                                                                                 | The entries those edits can change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `pxsig_stale`       | `project`, `limit` (200), `max_files` (400)                                                                                                                                                                                                   | Verdicts older than an edit that can change them, and verdicts made on a render of a different size                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `pxsig_react`       | `project`, `run` (false), `since` (`main`), `limit` (100)                                                                                                                                                                                     | The React Compiler's alerts for the changed component and hook files, compared with the merge base: `summary`, `alerts` (each with its sentence), `functions` (alerts first: `change`, the outcome `before` and `now`, the rules and lines), `base` and `backend` (the compiler: `name` `babel` or `oxc`, versions, and `label` in words). Reads the last `reports/react.json`; `run: true` runs the analysis first, as `pxsig react --since <since>` does (no browser; while the server holds the store nothing is saved and `heldBy` names it). Without results, `ran: false` and why. Alerts only: nothing accepts or silences one ([cli.md](cli.md)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `pxsig_check`       | `project`, `ids`, `stories`, `changed_files`, `since`, `all`, `timeout_s` (900)                                                                                                                                                               | Re-renders and re-checks the selection, waits, and returns the states and problems. A story (or entry) not in the manifest yet is registered first when Storybook is healthy: its entries come back in `registered`, NEW, with no signature, for a person to approve. A name that cannot be registered comes back in `skipped` with the reason, and `checked: 0` carries a `note`. When warn mode applies, `enforcement` (the gates, what would have failed) and `wouldFail`. With `since` or `changed_files`, `react`: the React Compiler's alerts for those files (as `pxsig_react`), or `{ skipped }` and why. Each checked entry that had an open rejection comes back in `rejections`: `closed: passes` or `open: still differs` (accessibility: `closed: no new violations` or `open: new violations remain`). Never writes baselines. Through the server, a story id checks every mode of that story; an entry id of another mode, that entry. A name the manifest does not have yet registers its story, and through the server every mode of it is checked.                                                                                                  |
| `pxsig_review`      | `project`, `action` (`reject`, `unreview`, `a11y-reject`, `a11y-unreview`), `ids`, `confirm` (all three required), `note`                                                                                                                     | Marks entries for attention: `reject` marks the visual change rejected, `a11y-reject` marks the axe violations for a fix, and `unreview` / `a11y-unreview` clear a rejection an assistant made. `note` (reject and a11y-reject): the reason in the person's words, one line of at most 280 characters, kept as an assistant's and never in place of a person's reason. Logged as `via: "mcp"`. There is no approve, accept or unaccept: those are a person's. Needs the server.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `pxsig_doctor`      | `project`, `component`, `status`, `limit` (40), `repair` (`none`, `plan`, `apply`), `only`, `offline`, `stale`                                                                                                                                | The integrity ledger, filtered; with `repair`, the plan or the applied repairs (`stale: true` also re-checks stale verdicts). `apply` takes the store lock, or goes through the server that holds it; it refuses while another process holds it. Never prunes, never approves. The repairs that write baseline files (`restore-baseline-image`, `convert-legacy`) are a person's: here they are planned blocked, and naming one in `only` with `apply` is refused ("refused: <action>: repairs that write baseline files need a person: use the dashboard or `pxsig doctor --repair --apply` in a terminal").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `pxsig_history`     | `project`, `limit` (10)                                                                                                                                                                                                                       | The last runs; a run under warn mode carries `wouldFail` and its gates                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `pxsig_help`        | `name` (a command, `command subcommand`, topic, setting key or `global`; none: the list of names)                                                                                                                                             | pxsig's own help, the same as `pxsig help <name>`. Read-only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `pxsig_setup_plan`  | `dir` (the folder the server serves, the default, or a project its workspace lists, by path or name)                                                                                                                                          | `pxsig init`'s plan for the folder, the same as `pxsig init --plan --json`: `existing`, `undecided`, `questions`, with `dir` (relative) and `apply` (the command an agent answers with, and its rules). Read-only ([setting a package up](#setting-a-package-up)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## Setting a package up

`pxsig_setup_plan` returns the questions `pxsig init` would ask in a folder, as data: each with its
`key`, `ask`, `default`, what was detected (`detected`: the Storybook folders, the stories folder,
the breakpoint width candidates with where each was seen), `choices`, `personOnly` and
`personOnlyWhen`, `set` (the config has it), `applies` and `action`; `existing` (the folder has a
config) and `undecided` (`["capture.widths"]`: the widths are left to a person). It is the plan
`pxsig init --plan --json` prints without `--yes` ([cli.md](cli.md#pxsig-init-dir)), with folder
settings that leave the project redacted (below), plus `dir`, the folder relative to the one the server serves, and `apply`, the
command and its rules.

It writes nothing. An agent applies answers only through the CLI, `pxsig init [dir] --set
<key>=<value> --write` run from the folder the server serves, under the agent's rules: only keys the
config does not have, and never a person-only answer (init refuses one, names the command for the
person and keeps the default). A question with `personOnly` (or the case in `personOnlyWhen`) needs
a person: ask your user to run `pxsig init [dir] --set <key>=<value>` in a terminal
(`apply.personOnly` has the exact command).

`dir` is the folder the server serves (`.`, the default: `PXSIG_WORKSPACE`, or the legacy
`PXSIG_ROOT`, when set, else the one it started in) or a project its workspace lists
(`pxsig.workspace.json`), by its path from that folder or by its name; anything else is refused.
Folders are compared by identity (device and inode), not by how their path is spelt: a folder whose
real path is not under the served folder's is refused, and so is the home folder or any folder above
it, whatever path (a symlink, another case, a macOS firmlink) names it. A folder whose file system
reports an inode of 0 has no identity and matches no other: it is refused as `dir`, and when the
served folder is one, the tool refuses every `dir` and returns no plan.

In the answer, the folder settings (`srcRoot`, `storybook.configDir`, `storybook.staticDir`) are
never returned as written. Each is resolved as the config resolves it (`$workspace/x` from the
workspace root, which may be above the served folder; a relative value from the package folder),
real-pathed where it exists, and shown as its path from the served folder (`web/src`) when it is
inside it, which is decided by identity (dev:ino), so a link or a Windows short name does not change
the answer. Otherwise it reads `(outside the project)`, and so does a value pxsig does not show: one
starting with `~` or a `$` other than `$workspace/`; one whose path (after `$workspace/`) starts
with two slashes of either kind (`//`, `\\`, `/\`, `\/`) or names a drive letter (on Windows, an
absolute path on the served folder's drive excepted), which is never given to the file system (a UNC
lookup, or one on a mapped drive, would reach the network); or a backslash form on macOS or Linux.
Other values are as the config has them.

## Rejections

A person's rejection stays open past the entry's next check, with the reason, the checks since and
a packet: full-size crops of the changed regions, `rejection.md` and `rejection.json`, in the
store's git-ignored `reports/rejected/<id>/` (`<id>.a11y/` for accessibility)
([configuration.md](configuration.md#rejections)).
`pxsig_rejected` reads them, and `pxsig rejected` prints the same ([cli.md](cli.md)).

| Field         | Meaning                                                                                                                                                                                                                                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `note`, `via` | The leading reason: the newest a person gave, else the newest. `from` says who gave it, in words: an assistant's reads "mcp, an assistant at the person's request"                                                                                                                |
| `notes`       | The reasons, newest first: the newest 20, and when a person's newest note or newest reason is older than those, they take the last places (at most two), so an assistant's reasons never push them out; each with `at`, `via`, `from` and `ref` (the decision's opaque reference) |
| `state`       | The entry's state now: `changed` after a re-check that still differs, while the rejection stays open                                                                                                                                                                              |
| `checks`      | The checks since the rejection: `at`, `pass`, and `ssim` (visual) or `new` (accessibility)                                                                                                                                                                                        |
| `regions`     | The changed regions in full-size pixels, largest first, each with `crops` (`baseline`, `current`, `diff`), or null when too large to crop                                                                                                                                         |
| `packet`      | The packet folder; every path is relative to the store (`store`, relative to the workspace)                                                                                                                                                                                       |
| `prompt`      | One paragraph for the fix: the reason, the goal, where the details are and the re-check command                                                                                                                                                                                   |
| `next`        | The re-check command; the answer's `next` names every entry shown, and says never to approve                                                                                                                                                                                      |

Images are file references by default. `images: "crops"` returns each crop inline under a label
("`<id>` region 1 of 3, 412,88 36×16: baseline"), and `full` also the packet's `baseline.png`,
`current.png` and `mask.png`: at most 18 images per call and 1.5 MB each, the rest as paths. Reasons
are kept only while git says the store's `reports/` is ignored (or the store is in no repository),
so a normal commit does not pick them up; a git error keeps none. pxsig sends nothing anywhere: a
reason or an image reaches a model only through a tool the person runs (an MCP client, or an
assistant reading pxsig's output or the store's files).

## Text labels

With text capture on ([configuration.md](configuration.md#text)), a check labels what changed in
the text a render draws: each check row's `textDiff` ([spec.md](spec.md#text-labels)). The tools
carry it as follows.

| Field         | Where                       | Meaning                                                                                                                                                                                                                                         |
| ------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `textKind`    | `pxsig_list`, `pxsig_entry` | `copy`, `copy-reflow`, `moved`, `restyled`, `pixel` (changed pixels outside text), or null when no text differs                                                                                                                                 |
| `textState`   | `pxsig_list`, `pxsig_entry` | Why text was not compared: `env-differs` (text is compared only within one environment; a render from this environment approved as the baseline gives labels), `no-baseline` (the baseline has no text record until its next approval), `error` |
| `textSummary` | `pxsig_list`, `pxsig_entry` | The labels in one line: `Copy, reflow: 3 copy changes, 3 runs moved. No pixels changed outside text.`                                                                                                                                           |
| `textDiff`    | `pxsig_entry`               | The row's labels in full: each change's strings (`was` / `now`, or `s`), its move in px (`dx`, `dy`), its box, `path` and stable `key`                                                                                                          |
| `textLines`   | `pxsig_entry`               | One sentence per change, then the changed pixels outside text: `Copy: "1" → "1␠" (whitespace only: a space added)`                                                                                                                              |

An agent can search the source for a changed string and compare against its box with no image
reading. Labels only: a text kind never changes an entry's state, verdict or exit code, and a copy
change is still a change for a person to approve.

## Masks

A render's masks ([configuration.md](configuration.md#masks)) are painted over before the compare,
and the check row records them ([spec.md](spec.md#masks)). The tools carry them as follows.

| Field           | Where                       | Meaning                                                                                                                                                                                                |
| --------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `masksBlocked`  | `pxsig_list`, `pxsig_entry` | Why no approval passes the entry, `{ coverage?, root?, problems? }` ([spec.md](spec.md#masks)): it fails, and no decision is recorded on it                                                            |
| `masksChanged`  | `pxsig_list`, `pxsig_entry` | The masks differ from the baseline's: `{ added, removed, grew, moved, count }`, selectors. The entry fails with `masks changed: …`                                                                     |
| `masksCoverage` | `pxsig_list`, `pxsig_entry` | Every mask's share of the capture together, when over 25%: a warning                                                                                                                                   |
| `masksLarge`    | `pxsig_list`, `pxsig_entry` | The masks over 25% of the capture, `{ selector, source, area }`: a warning, never a verdict                                                                                                            |
| `masks`         | `pxsig_entry`               | The render's masks: `selector`, `source` (`attribute`, `story`, `project`, `workspace`), `reason`, `area` (0..1), `count` (the elements matched), `px` and `rects` (the masked pixels and their boxes) |
| `masksBaseline` | `pxsig_entry`               | The baseline's masks, the same shape, beside a change                                                                                                                                                  |
| `maskWarnings`  | `pxsig_entry`               | One sentence per finding: each reason no approval passes the entry, the masks' total share when over 25%, and each mask over 25%: `[data-volatile] (attribute) covers 62% of the capture, over 25%: …` |

`pxsig_doctor` lists the masks in force for the project (`masks`): see
[integrity.md](integrity.md#pxsig-doctor).

## The approval guard

Approving writes a baseline. That is the owner's decision, not the agent's, so the MCP server
cannot approve at all.

- `pxsig_review` has no `approve`, `a11y-accept` or `a11y-unaccept`. It can mark entries rejected
  and clear a rejection: a rejection only asks for attention, and never writes a baseline or an
  accepted list.
- The server enforces this, not only the tool. The MCP server sends the server's MCP token
  (`serve-<port>.mcp.token` beside the CLI's, see [server.md](server.md#guards)), which the server
  accepts on `reject`, `unreview`, `a11y-reject` and `a11y-unreview` only, logged as `via: "mcp"`.
  This binds the MCP server. An assistant that also has a shell running as the person could read the
  CLI's token file: the guard prevents approvals nobody meant, and it is not authentication
  ([server.md](server.md#guards)). An `unreview` or `a11y-unreview` of a person's approval, review
  or accept that still counts ([server.md](server.md#writing)) is refused (403, "clearing an approval needs a person: …", "clearing a review needs a
  person: …"): clearing one would restore the old baseline or accepted list, or leave the reviewed
  baseline unreviewed, overriding the person. So is one of a rejection a person made, or gave a
  reason for (403, "clearing a person's rejection needs a person: use the dashboard"): the reason
  would go with it. A reject on an entry a person rejected keeps the person's decision and reason,
  however many times it is repeated: the person's newest reason is always kept. A `reject` or
  `a11y-reject` of an entry a person approved, reviewed or accepted is refused (an approval,
  review or accept only while it still counts: [server.md](server.md#writing); 403, "rejecting an
  approval needs a person: use the dashboard", "rejecting a review needs a person: use the
  dashboard", "rejecting an accept needs a person: use the dashboard"): its rejection would replace
  the person's record in `review.json` (or `a11y-review.json`), and an unreview of it would then
  remove that record. The baseline, the accepted list and the logs would stay, but the entry would
  wait for a decision again and lose its one-click undo. A `pxsig_check` does not lift the refusal
  while the entry's baseline still holds the approved bytes and the new render passes against them
  (for an accept: `a11y.json` holds its list and axe found nothing off it, whether or not the render
  passes). An approval goes when the render fails, is flaky (passed on a retry) or errors; an accept
  goes when the render errors or has a violation off its list; a check without accessibility results
  leaves it ([server.md](server.md#guards)). A re-check that drops the record (for an approval a
  failing, flaky or erroring render; for an accept a render error or a violation off its list) can
  be caused by the MCP: a check, the MCP's `pxsig_check` included, renders `storybook.staticDir`
  when nothing answers at `storybook.url`, and that build may be stale; a story may also render
  differently between runs. After that the MCP's reject is accepted. The baseline, `a11y.json` and
  the approval log stay; `pxsig approve undo <batch>` restores the old baseline (with the server
  stopped: it takes the store's lock), and an accept's list stays until a person changes it (the
  dashboard's unaccept, `pxsig a11y --prune`). `pxsig_review` sends each id once, in order, and
  stops at the first refusal, naming the id and the ids done before it.
- `pxsig_doctor` writes no baseline file: its `restore-baseline-image` and `convert-legacy` steps
  are planned blocked, and naming one with `apply` is refused. The server applies the same rule to
  the MCP's token (planned blocked; 403 when named with `apply`).
- `a11y-unaccept` is a person's too, although it makes the report stricter: it edits the accepted
  list a person set.
- `pxsig_review` refuses unless `confirm: true`, and its description tells the model to pass it
  only when the user explicitly asked for this action on these exact entries.
- The commands that need a person (`pxsig approve apply`, any `check --update`, and the rest in
  [agents.md](agents.md#what-a-marker-changes)) are refused under an assistant's marker, with a
  message naming it.
- The server's instructions to the model say so: "Approving and accepting are the person's: never
  approve, never accept, and never call `/__pxsig/approve`; ask the person to review in the
  dashboard." They also say: "Before a visual fix, read pxsig_rejected: the reviewer's reason
  and the changed regions at full size; after the fix, re-check those ids with pxsig_check."
- No MCP result carries a ticket or a token. `pxsig_status` gives the dashboard's address
  (`server.dashboard`), which cannot make a decision without the link's cookie.

A typical session: `pxsig_status`, then `pxsig_list`, then `pxsig_entry` on what changed, then
`pxsig_check` after a fix. With open rejections: `pxsig_rejected` before the fix, and
`pxsig_check` with those `ids` after it ([agents.md](agents.md#fixing-a-rejection)).
