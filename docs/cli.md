# Command line

pxsig has two command-line tools with the same name:

- **`pxsig` (npm)**, the one you use: projects, manifests, renders, checks, review, integrity, the
  server and the MCP server. `npx pxsig <command>`.
- **`pxsig` (binary)**, the Rust engine the npm CLI drives. You rarely call it yourself. See
  [The engine binary](#the-engine-binary).

## Common options

| Option                       | Meaning                                                                                                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--project <name or folder>` | The project. Optional inside a project's folder, or when the workspace has one project. `PXSIG_PROJECT` does the same.                                                                                                               |
| `--all`                      | Read commands only: every project in the workspace. (`check --all` and `react --all` keep their own meanings: every entry; every module.)                                                                                            |
| `--workspace <dir>`          | The workspace, for every command and for what it starts (the full check, the server, the report). `PXSIG_WORKSPACE` does the same.                                                                                                   |
| `--json`                     | Print the command's data as one JSON document on stdout. Logs go to stderr. Not every command has one: `serve`, `mcp`, `cat` and the static `report` start another program, and `check --full` prints log lines (read `check.json`). |
| `--plain` (or `--markdown`)  | Markdown output. Both are switches: they never take the next word as a value.                                                                                                                                                        |
| `--pretty`                   | Terminal output: colour, aligned tables, links, a spinner, inline images in terminals that support them.                                                                                                                             |
| `--help`                     | With a command, that command's page (`pxsig check --help`, `pxsig approve apply --help`); alone, the command list.                                                                                                                   |
| `--version`                  | The versions of this CLI, the engine it would run and the UI contract (`pxsig version` is the same; `--json` as data).                                                                                                               |

Config flags, accepted by every command, form the top configuration layer (see
[configuration.md](configuration.md#layers)): `--storybook-url <url>`, `--storybook-static <dir>`,
`--storybook-config <dir>`, `--grid <n>`, `--min-cell-px <n>`, `--settle-ms <n>`, `--browser <ws://…>`
(render with that Playwright browser server instead of launching one here; [container.md](container.md)),
`--no-react` (every React feature off for this run, render counting included; [configuration.md](configuration.md#react)),
`--no-text` (no text record beside a render in this run; [configuration.md](configuration.md#text)).
Paths are relative to the current folder. A flag no command takes, and a number flag (`<n>`) whose
value is not a whole number in its range, exit 2 before anything runs: `--retries`, `--settle-ms`
and `--min-cell-px` start at 0, every other one at 1, and a port is at most 65535. (`cat` passes
its flags to the engine, which checks them.)

### Several projects

The read commands (`status`, `list`, `stale`, `a11y`, `history`, `doctor`, `rejected`) cover every project when
given `--all`, and also when the workspace has several projects and neither `--project` nor the
current folder picks one. Their tables then start with a Project column, `--json` prints
`{ "projects": [{ "project": …, …the single-project data }] }`, and the exit code is the worst one.
The commands that work on one project (`entry`, `check`, `affected`,
`react`, `approve`, `config`, `manifest`, `migrate`, `a11y --prune`, `doctor --repair --apply`,
`report`) exit 2 when none is chosen. `snapshot` covers every project by default.

### Output formats

Without a flag, the format is `PXSIG_FORMAT` if set, else `pretty` on a terminal and `plain`
otherwise. A run in CI (`CI` set) or under a coding assistant's marker gets `plain`, even in a
real terminal ([agents.md](agents.md#markers); `PXSIG_AGENT` marks any other shell).

`plain` is written for logs and agents: GitHub-flavoured Markdown tables, no colour codes, no
redraws, image paths relative to the current folder (`./…`, `../…`; never absolute, which would
name the user), and a "Next" section with the exact commands to run. `NO_COLOR` and
`FORCE_COLOR=0` turn colour off in `pretty`.

### Exit codes

| Code           | Meaning                                                                                                                                                                                                                                                                                                                                 |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0              | OK                                                                                                                                                                                                                                                                                                                                      |
| 1              | Problems found: changed entries (`check`), stale verdicts (`stale`), integrity issues (`doctor`), a migration that differs (`migrate`). Also a typed confirmation that did not match (`doctor --repair` instead skips that repair and runs the others), or an `a11y --prune` that a decision since the list made stale: nothing written |
| 2              | Usage or setup error: unknown command, flag or project, no project chosen for a command that needs one, no manifest, Storybook unreachable or broken, missing binary, the store locked by another writer, a failed `report`, a refused `approve apply` plan                                                                             |
| 3              | Needs a person at a terminal (below)                                                                                                                                                                                                                                                                                                    |
| `advisoryExit` | Warn mode: only gates on `warn` would have failed. `0` by default, or 10 to 125 when the config sets `enforcement.advisoryExit` ([configuration.md](configuration.md#enforcement))                                                                                                                                                      |

### Warn mode

A gate the committed config sets to `warn` ([configuration.md](configuration.md#enforcement)) runs
the same checks and exits `advisoryExit` where only it would have failed. `check`, `approve
verify`, `doctor` and `stale` then print an ADVISORY first line (which gates, from where, until
when) and last line (what would have failed). Setup errors (2) and refusals (3) are never warned,
and a real failure in another project still wins over an advisory exit.

| Flag                | Who                    | Meaning                                                                                                                                                                                                |
| ------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--warn[=gates]`    | a person at a terminal | Warn mode for this run, for the named gates (comma-separated: `visual`, `a11y`, `verify`, `env`, `doctor`, `stale`; all without a value). Refused with exit 3 in CI, under an assistant or when piped. |
| `--enforce[=gates]` | anyone                 | Enforce the named gates (all without a value) whatever the config says. `PXSIG_ENFORCEMENT=enforce` does the same.                                                                                     |

The a11y gate (new axe violations) is on `warn` by default and says nothing unless a new
violation appears; then one ADVISORY line, exit 0.

### Commands that need a person

Writing baselines without reviewing each one, undoing approvals and pruning files are refused
unless stdin and stdout are both a terminal, `CI` is not set, and the environment carries no
coding assistant's marker ([agents.md](agents.md#markers)). These are: `check --update` (any
selection), `approve apply`, `approve undo`, `approve verify --adopt`, `approve repair-records --yes`,
`a11y --prune`, `doctor --repair --apply --prune`, `doctor --repair --only log-torn --apply`,
`doctor --repair --only restore-baseline-image|convert-legacy --apply` and `serve --link`. A refusal
exits 3 and says why: "refused under copilot (AI_AGENT=github_copilot_vscode_agent)", "refused in CI
(CI is set)", "refused: output is piped" or "refused: input is not a terminal".

When allowed, most ask for a typed confirmation phrase. `approve repair-records --yes` takes `--yes`
as the confirmation of the list it printed; `serve --link` asks for none (it prints the link, and
with `--open` or `--copy` also opens or copies it). `doctor --repair --apply` writes baseline files
(its `restore-baseline-image` and `convert-legacy` steps) only under the same conditions, with no
phrase: otherwise those steps are planned blocked and the others run, and naming one in `--only`
exits 3.

Per-entry approval stays in the dashboard and the Storybook panel, where a person sees the images.

## Help

### `pxsig help [name]`

Alone (or `pxsig --help`), the index: every command and subcommand with its summary and usage,
the commands that need a person, and the topics. `pxsig help topics` lists the topics with their
titles. With a name, one page:

- **a command or subcommand** (`pxsig help check`, `pxsig help approve apply`): usage, flags with
  their defaults and the setting or variable each overrides, exit codes, what it changes (reads
  only, writes the store, writes baselines, needs a person), examples;
- **a topic**: `agents`, `approvals`, `catalog`, `exit-codes`, `platforms`, `troubleshooting`,
  `dashboard`, `ci`, `volatile`;
- **a setting** (`pxsig help gate.threshold`): its file, meaning, values, default, and what it
  changes day to day;
- `global`: the options every command takes.

An unknown name exits 2 and names the nearest ones. `--json` prints the entry as data; the MCP's
`pxsig_help` returns the same. The pages come from `src/help/` in the package; a test keeps them in
step with this page, [configuration.md](configuration.md) and the code.

## Setup

### `pxsig init [dir]`

Set a package up. Writes `pxsig.config.json`, the store with its `.gitignore` and
`.gitattributes`, and, when a `pxsig.workspace.json` exists above the folder, the project's entry
in it.

Here _a person_ is someone at a terminal (stdin and stdout are terminals, `CI` is not set, no
assistant's marker) running without `--json`. A run with `--json` is never a person's, even at a
terminal: it follows the agent rules below, so it never overwrites a key the config sets and never
gives a person-only answer.

**The questions.** A person at a terminal is asked the setup questions one at a time, each with its
default in brackets; Enter keeps it. They cover the project name, the dashboard title, the stories
folder, Storybook's URL and folders, the store layout, theme modes and the default mode,
accessibility checks, text capture, React compiler analysis, breakpoint widths and the width shown
first, reviewing every changed width, the responsive suite's themes, approving a story's entries
together, gates on warn while adopting, and whether to set the coding assistant up now (which runs
`pxsig setup assistant`). A question whose setting this version of pxsig does not read yet is not
asked. `--yes` asks no setup question and keeps every default; on an existing config a person is still
asked for a typed `yes`. CI, piped output, an assistant and `--json` are never asked: every
question takes its default, except the breakpoint widths, which are a person's choice. Init then
writes no `capture.widths`, lists the widths it found, and names the commands that set them
(`pxsig init --set capture.widths=… --write`, or `pxsig init --yes` at a terminal); in `--json`,
`undecided` holds the key, the suggested widths and every candidate with where it was seen, and
`next` the commands (`{ cmd, why }`). A printed command never repeats this run's answers: each
names one thing. It names the folder only by a path under the current one; a folder elsewhere is
named by its name in the description. A default is written only when
it differs from the built-in one, or when an earlier answer needs it (new widths get their order and
`responsive.defaultWidth`); `srcRoot` is always written.

The defaults come from what init finds in the folder, and init lists every setting it writes:
`.storybook/` as `storybook.configDir`, a `storybook-static/` build folder as
`storybook.staticDir`, the folder all stories are under (from that build's `index.json`) as
`srcRoot`, and as `capture.widths` the widths suggested from the breakpoints of `@media` and
`@container` queries and design-system breakpoint tokens (the person also sees Storybook's
viewport presets beside them). Paths in the config are relative to the
package folder. With a `staticDir`, `manifest`, `check` and the server serve that build themselves
when nothing answers at `storybook.url`, so no Storybook needs to be running:

```sh
npx storybook build                        # writes storybook-static/
pxsig init --storybook-static storybook-static
pxsig manifest && pxsig check --full
```

**For an agent.** `pxsig init --plan --json` writes nothing and prints
`{ existing, undecided, questions: [{ key, ask, default, detected?, choices?, personOnly, personOnlyWhen?, set, applies?, action? }] }`
(`undecided`: the keys whose default this run would not take, `["capture.widths"]` without `--yes`):
each question with its default, what was detected, and whether only a person may give the answer
(`personOnly`, and `personOnlyWhen` for when). The MCP's `pxsig_setup_plan` returns the same plan
([mcp.md](mcp.md#setting-a-package-up)). `--answers <file.json>` (`{ "<key>": answer }`, null
removes a key), `--set key=value` (repeatable, as typed at the prompt) and the flags below answer
questions; the rest keep their defaults (the widths are left unset, as above). Without a person, an answer may only fill a key the config
does not have and never be one only a person may give (turning `a11y` off, turning
`responsive.reviewEveryWidth` off where the config has it on, changing `approvals.byStory`,
putting a gate on warn): such an
answer is refused, listed under `refused` with the command for the person ("ask your user to run:
pxsig init --set approvals.byStory=yes in a terminal"), and its default kept. A bad answer, or a key
that is no question, exits 2 and writes nothing.

**An existing config.** Init never changes a key the config sets unless a person answers it. It
asks only the questions the config does not answer, shows the settings it would add, and writes them
after a person's typed `yes`, `--write` or not; anything else keeps the file as it is, and `pxsig
init` asks again. Without a person (CI, piped output, an assistant, or `--json`), `--write` writes
them; it adds no widths unless they are answered (or
`--yes` is given). Without a person and without `--write`, the config is not changed: the settings
are listed (in `--json`, `changes` with `written: false`) with a note that the same command with
`--write` writes them. A config that
does not parse is left as it is. The store files and the workspace entry are written either way.

| Flag                            | Meaning                                                                                                                                                                                                                          |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--name <name>`                 | Project name (default: the folder name).                                                                                                                                                                                         |
| `--label <text>`                | `label`: the project's label, the dashboard title after "pxsig •" when the workspace has none (1 to 60 characters; default: the project name).                                                                                   |
| `--src <dir>`                   | `srcRoot` (default `src`).                                                                                                                                                                                                       |
| `--storybook-url <url>`         | `storybook.url`.                                                                                                                                                                                                                 |
| `--storybook-config <dir>`      | `storybook.configDir`. `$workspace/` paths are kept as written.                                                                                                                                                                  |
| `--storybook-static <dir>`      | `storybook.staticDir`: a Storybook build (`index.json` + `iframe.html`), served on a free port when nothing answers at `storybook.url`.                                                                                          |
| `--layout <package\|colocated>` | `store.layout`. With `colocated` (here or in the workspace defaults), init also adds `*.psig binary diff=psig` to the root `.gitattributes` (the workspace's, else the package's) if no line there sets attributes for `*.psig`. |
| `--yes`                         | Ask no setup question: every question keeps its default, the suggested widths included. On an existing config a person is still asked for a typed `yes`.                                                                         |
| `--plan`                        | Print the questions, defaults, detected values and person-only answers; write nothing (`--json` for data).                                                                                                                       |
| `--answers <file.json>`         | Answers from a file: `{ "<key>": answer }`. The other flags win over it.                                                                                                                                                         |
| `--set <key>=<value>`           | One answer, as typed at the prompt; repeatable, and wins over `--answers` and the flags above.                                                                                                                                   |
| `--write`                       | Without a person (CI, piped output, an assistant, or `--json` even at a terminal), write the missing settings on an existing config. A person is always asked for a typed `yes`.                                                 |

### `pxsig projects`

The projects in the workspace: name, folder, entry count, integrity headline. The heading, and
`workspace` in `--json`, name the workspace by its folder's name, never its path.

### `pxsig config`

The resolved configuration of a project: the files it came from and the paths (relative to the
current folder; absolute in `--json`), the store layout,
the binary in use, and every setting with the layer that set it: `defaults`, `workspace defaults`,
`project config`, `env` or `flags`. `--json` prints the same as one document, with the merged
`config` and a `sources` map (dotted key → layer). Config flags given to `config` show up as
`flags`, so `pxsig config --grid 32` shows what a run with `--grid 32` would use.

### `pxsig setup [assistant] [--assistant name] [--print]`

The coding assistant's recipe ([agents.md](agents.md#recipes)). A person at a terminal is asked
which assistant is used here (a numbered list); `pxsig setup vscode` or `--assistant vscode` names it
(`pxsig setup --print`, or any run without a person, lists the names). It prints the MCP entry,
which starts the server with the local install (`node <repo>/node_modules/pxsig/bin/pxsig.mjs mcp`,
relative where the client starts in the repository; no `npx`), the policy that can turn it off on a managed machine, and the instruction for the
assistant not to approve. It then offers the repository's MCP file (for example
`.vscode/mcp.json`) and the instruction file (for example `.github/copilot-instructions.md`),
each created only on a typed yes and only when it does not exist. An existing file is never
edited: the block to add is printed. Files in the home folder are printed, never written; no other
tool's CLI is started.

`--print` prints and writes nothing; so does every run in CI, piped or under an assistant, where
`setup` asks nothing (without `--assistant` it lists the names). `--json` prints the recipe as
data and writes nothing; its `root` is the repository relative to the current folder (`.` for
it), or the folder's name when it is outside.

### `pxsig manifest [--suite name]`

Rebuild the project's manifest from the running Storybook (or, when `storybook.url` does not answer,
from the build in `storybook.staticDir`, served on a free port): every story under `srcRoot` times
its modes times its interaction states, with `parameters.pxsig` read from the stories. Existing
entries keep their baseline paths; new entries get their layout's baseline path and no baseline
yet. Prints where the stories came from (`from
<storybook.url>/index.json`, or `from <staticDir> (served at …)`) and the counts of new, removed and
skipped entries; `--json` has the same as `source: { url, staticDir }`. When `srcRoot` does not
exist, or no story in the index is under the project (another package's Storybook on that port), it
says so: as a warning when stories were still found, otherwise in the error (exit 2). It warns,
without changing the exit code, for each state name, mode name or action not of its
form ([configuration.md](configuration.md#story-parameters)); `--json` lists them in `warnings`.
`--suite` writes `manifest.<suite>.json`; `--json` gives `path` and `source.staticDir` relative to
the workspace (the folder's name when it is outside it). It writes under the store lock
(`<store>/reports/.lock`), like the full check: while another writer (the pxsig server, a check)
holds it, it names the holder, writes nothing and exits 2. A holder whose heartbeat stopped more
than 10 minutes ago can be taken over by a person at a terminal typing `TAKE OVER`; without a person
it exits 3, and when the phrase is not typed, 1. When its own lock is taken over while it reads the
stories, it writes nothing and exits 2.

### `pxsig migrate --from <dir> [--apply] [--no-verify]`

Move a pre-0.2 store into this project. A dry run without `--apply`; `--apply` takes the store
lock. See [migrating.md](migrating.md).

## Status and review

### `pxsig status`

The default command. Counts per state, accessibility totals, the components with the most changed
entries, whether the server is up, the integrity headline, and files edited since the report.

### `pxsig list [state]`

Entries in one state, with SSIM, the share of changed cells, and the first gate reason, followed by
the entry's text label when its text was compared (`· text: copy, reflow`; see
[configuration.md](configuration.md#text)).

| Flag                 | Meaning                                                                                                                                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `state`              | `problems` (default: changed, new, error, flaky, rejected), `changed`, `new`, `error`, `flaky`, `rejected`, `approved`, `drift`, `pass`, `skipped`, `a11y`, `all`. Also `--state`.        |
| `--component <text>` | Entries whose id contains this text.                                                                                                                                                      |
| `--mode <name>`      | One mode.                                                                                                                                                                                 |
| `--text <kind>`      | Entries whose text labels are this kind: `copy`, `copy-reflow`, `moved`, `restyled`, or `any` (any text change). Without a state, every state: a copy change under the gate still passes. |
| `--limit <n>`        | Rows shown (default 30).                                                                                                                                                                  |

### `pxsig entry <id>`

One entry: state, metrics, gate reasons, changed regions, accessibility, review decision, a link to
the dashboard, and the paths of its images. `--images baseline,current,diff` chooses the images.
An entry with an open rejection gets a **Rejection** block: the reason (in Markdown, inside a
fenced `text` block), who gave it, the packet folder, and the next commands (`pxsig rejected
<id>`, `pxsig check <id>`).

When the entry has text labels, a **Text** block follows the gate reasons (and the Rejection
block, when there is one): the kind (Copy, Copy,
reflow, Text moved, Text restyled, Pixel change), then up to 8 sentences, one per change, then the
changed pixels outside text:

```text
### Text — Copy, reflow

- Copy: "1" → "1␠" (whitespace only: a space added)
- "new · of 1" moved 4.2px right, and 2 more runs the same way, pushed by the copy change "1" → "1␠"
- No pixels changed outside text.

Labels only. The gate and the decision are unchanged.
```

A string shows a space at either end (every space, for a change in whitespace only) as `␠`. A row
whose text was not compared says why in one sentence (`env-differs`: text is compared only within
one environment). `--json` carries the row's `textDiff` and every sentence as `textLines`.

### `pxsig rejected [ids…] [--kind visual|a11y] [--closed] [--prompt] [--limit 20]`

The open rejections, as MCP `pxsig_rejected` gives them ([mcp.md](mcp.md#rejections)): for each,
the reason and who gave it (an assistant's reads "mcp, an assistant at the person's request"), the
earlier reasons, the entry's state now, the goal, the checks since, the changed regions with the
paths of their full-size crops (relative to the current folder), the packet's `rejection.md`, then
the re-check command for all of them and "Never approve: approving is the person's." A rejection
stays open past the entry's next check until it passes, a person approves it (or accepts its
violations), undoes it or dismisses the reason, or the entry leaves the manifest. Not `pxsig list rejected`: that list shows decisions, which a re-check clears. There is no
reject in the CLI.

| Flag                  | Meaning                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ids…`                | Only these entries.                                                                                                                                                                         |
| `--kind visual\|a11y` | One kind: visual changes or accessibility violations (default both).                                                                                                                        |
| `--closed`            | The last closed rejections, from the store's `reports/rejections.ndjson`: how each closed and its reasons, no images.                                                                       |
| `--prompt`            | Only the paragraph for an assistant, one per open rejection, and nothing when there is none: for a session-start hook ([agents.md](agents.md#a-session-that-starts-with-the-open-reasons)). |
| `--limit <n>`         | Rejections shown (default 20).                                                                                                                                                              |

On a terminal it is styled; piped it is Markdown, ready to paste, with each reason inside a fenced
`text` block; `--json` carries the whole answer. For example, piped:

````text
## Rejected: components-card--default@dark — visual · since 2026-11-08T09:12:04.511Z

Reason, from the dashboard:

```text
The caption next to the figure sits 4px too far right.
```

- **State now:** ◆ changed
- **Goal:** what the reason asks; with no reason, restore the baseline's look
- **Checks since:** still differs 2026-11-08T09:20:31.020Z
- **Changed:** 412 px in 1 region · SSIM 0.987
- **Packet:** ./.pxsig/reports/rejected/components-card--default@dark/rejection.md

| # | x, y | w × h | px | Crops |
| ---: | --- | --- | ---: | --- |
| 1 | 388, 64 | 84 × 64 | 412 | ./.pxsig/reports/rejected/components-card--default@dark/crops/1.baseline.png · … |

**Next**

- `pxsig check components-card--default@dark` — after the fix: a pass closes the rejection

Never approve: approving is the person's.
````

### `pxsig stale [--limit 200]`

Verdicts that cannot be trusted as current: older than an edit to a file that can change the entry
(traced through the import graph), or made on a render of a different size than the one on disk.
Exit 1 when there are any, or when too many files were edited since the oldest verdict to trace
them one by one (the stale gate: `advisoryExit` on [warn](#warn-mode)).

### `pxsig history [--limit 10]`

The last runs: when, how many entries, how many changed, which.

### `pxsig a11y [--component text] [--new] [--sarif file] [--limit 50]`

axe violations per entry, grouped by rule. `--new` shows only those not in the a11y baseline.
`--sarif <file>` also writes the last report's new violations as SARIF 2.1.0 (one result per entry
and rule, at the entry's story file), for code-scanning viewers; it changes no exit code.

### `pxsig a11y --prune [--dry-run] [--component text] [--mode m] [--only id,…] [--reason "…"]`

Accepted axe rules (`<store>/a11y.json`) that a fresh check shows no longer fire. A fixed rule
otherwise stays on the entry's accepted list and would hide the same violation if it came back.
Every accepted rule gets one class:

| Class         | When                                                                                                                                                                                                                                                                        |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prunable`    | A row for the entry, in `check.json` or any `check-<suite>.json`, where axe ran and the render did not fail, checked after the entry's last accessibility decision and its last approval, not stale (the test `pxsig stale` uses), and the rule is not among its violations |
| `still-fires` | That row lists the rule                                                                                                                                                                                                                                                     |
| `stale`       | The row is older than a decision, an approval or an edit that can change the entry                                                                                                                                                                                          |
| `not-covered` | No row where axe ran: never checked, `--no-a11y`, a render or axe error, or left out of its run                                                                                                                                                                             |

`--dry-run` lists them and writes nothing; anyone may run it, assistants included, and it exits 0.
It also prints the command that would decide the rest, for example `pxsig check --full --suite
matrix`. Without `--dry-run` it is a person's, at a terminal ([below](#commands-that-need-a-person)):
it lists the prunable rules, asks for `PRUNE <n> RULES`, removes only those, and writes one line
per entry to `<store>/a11y-decisions.ndjson`:
`{ at, via: "cli", ref, action: "prune", id, before, after, rules, batch, evidence: { report,
checkedAt }, pxsig }` (no name). The line carries no reason:
`--reason` (one line, at most 500 characters) is kept beside each line's `ref` in
`<store>/reports/decisions.ndjson`, only when `reports/` is git-ignored; otherwise the command says
`Reason not kept` and prunes all the same ([decisions.md](decisions.md#reasons-stay-on-the-machine)). While `pxsig serve` holds the
store it does the write, so the dashboard updates; otherwise the command takes the store lock. A
decision made between the list and the confirmation changes `a11y.json`, and the whole prune is
refused (exit 1): run it again.

### `pxsig affected <files…> | --since <ref>`

Which entries a set of edited files can change. Files are relative to the current folder.
`--since <ref>` uses the files changed since the merge base with that ref, plus staged, unstaged
and untracked work. Each path gets a class ([ci.md](ci.md#how-selection-decides)); a path the
selection cannot trace selects every entry, and the output lists the first ten such paths
(`--json`: twenty), each a candidate for `affects.ignore`. It also lists the unresolved imports
that add entries to every run (a candidate for `affects.aliases` or `affects.unresolved`).
`--json` has `changedFiles` (the paths), `reason`, `entries`, `ids` (the first 200), `all`,
`failSafe` (the first 20), `ignored` (the first 50), `baselines`, `records`, `otherSuites`,
`warnings`, `unresolved` (the first 20 not accepted that add entries) and `remote` (a count).

### `pxsig react [--since <ref> | --files a,b | --all]`

The React Compiler's verdict on the changed files, compared with the merge base: a component or
hook it compiled at the base and skips now, a new function it skips, a new reason it skips one, and
(with `react.lint`) a new Rules-of-React finding on a function that still compiles. Alerts only:
exit 0 whatever it finds; 2 for a usage or setup error. No Storybook and no browser: fast enough
for a pre-commit hook or an assistant.

`--since <ref>` (default `main`) uses the files changed since the merge base with that ref, plus
staged, unstaged and untracked work; `--files a,b` names files (relative to the current folder),
compared with `HEAD`; `--all` analyses every module that reaches an entry, with no comparison: how
much of the project the compiler compiles today. Analysed: changed `.tsx .jsx .ts .js .mts .mjs
.cts .cjs` modules that reach an entry or are Storybook config modules, minus `react.exclude`
(stories, tests, `.d.ts` and `.css.ts` by default); Flow files are skipped with a note; at most 300
files.

It runs the project's own `babel-plugin-react-compiler` with its own `@babel/core` (7 or 8), in a
small pool of worker threads, only for the files the cache (`<store>/cache/react`) does not have;
it never loads the project's Babel config. Neither package is a dependency of pxsig: without them
it prints one line and exits 0. With `"react": { "compiler": "oxc" }` it runs the engine's
built-in compiler instead (`react-compile`, experimental), in a process of its own, with no Node
packages ([`react.compiler`](configuration.md#react)). The `compiler:` line names the compiler the
run used. The result is `<store>/reports/react.json`; `--json` prints it.
Each of its `files` names how many entries the file reaches (`entries`) and which (`ids`; null
when it reaches every entry).
While another process holds the store (the server), it reads the cache and writes nothing:
`results not saved: …`.

```
## React — react: 1 files, 2 functions · 1 newly skipped by the React Compiler · 1 new findings · 0.7 s
compiler: babel-plugin-react-compiler 1.0.0 with @babel/core 7.29.7
- Button (src/Button/Button.tsx): compiled at main, skipped now: Cannot access refs during render (refs, line 3). Reaches 2 entries.
- Card (src/Button/Button.tsx): Calling setState synchronously within an effect can trigger cascading renders (set-state-in-effect, line 9). It still compiles.
```

`--sarif <file>` also writes the alerts as SARIF 2.1.0 (as `check --react-sarif` does); with
nothing analysed the file is written with no results.

Settings: [`react`](configuration.md#react). `react: false`, `--no-react` or `PXSIG_REACT=off` turns it off.

## Checking

### `pxsig check` (quick)

```
pxsig check [ids…] [--changed a.tsx,b.ts] [--since <ref>] [--all]
```

Re-render and re-check some entries. Uses the running server (warm browsers) when there is one;
otherwise runs the full check for just those entries (with one retry). Never writes baselines.
Exit 1 when a re-checked entry has a problem (or, with the a11y gate enforced, new axe
violations); `advisoryExit` when only gates on [warn](#warn-mode) would have failed; 2 when every
name was skipped. A story id checks every mode of
that story, with the server or without; an entry id of another mode (`button--primary@dark`) checks
that entry. A name the manifest does not have yet registers its story, and through the server every
mode of it is checked. A story the server registers for this check is logged in `repairs.ndjson` as
`via: "cli"`; one it registers for `pxsig_check`, as `via: "mcp"`. When the server does not answer
where the quick check looks (for example, `PXSIG_URL` names another address), the full check runs it
instead, and a story registered then is logged as `via: "check"`, by the server that holds the store
or by the check itself.

A story (or entry) id the manifest does not have yet is registered first when Storybook is
healthy, then checked: its entries arrive NEW, with no signature, for a person to approve. A name
that cannot be registered is printed as `not checked: <name>: <why>`.

The check ends with the project's integrity (`integrity: <headline>`, from `pxsig doctor`), before
Next (and, in warn mode, the ADVISORY line). When the
doctor cannot run it reads `integrity: unavailable (<reason>)`, and `--json` has `integrity: null`
with `integrityUnavailable: "<reason>"`; the exit code does not change.

| Flag                | Meaning                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `ids…`              | Entry ids or story ids.                                                                       |
| `--changed <files>` | The entries these comma-separated files (relative to the workspace root, or absolute) affect. |
| `--since <ref>`     | The entries the changes since `<ref>` affect.                                                 |
| `--all`             | Every entry.                                                                                  |

### `pxsig check --full`

The full check. `check` also takes this path when given `--update`, `--suite` or `--modes`.

```
pxsig check --full [--suite name] [--since <ref> | --changed a,b] [--modes a,b] [--only id,id]
                   [--concurrency 8] [--retries 2] [--no-a11y] [--link-base <url>] [--out <name>]
                   [--no-server] [--timeout-s 1800] [--strict-env] [--sarif <file>]
                   [--react-sarif <file>] [--warn[=gates]] [--enforce[=gates]]
                   [--update [--kind word] [--reason text] [--allow-masks [ids]]]
```

| Flag                                  | Default | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--suite <name>`                      | none    | Check `manifest.<suite>.json`; reports get the suite's name.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `--since <ref>`                       | none    | Only the entries affected by changes since `<ref>`. Others carry their previous result forward.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `--changed <files>`                   | none    | Only the entries these files (relative to the workspace root, or absolute) affect.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `--modes <a,b>`                       | all     | Only these modes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `--only <ids>`                        | all     | Only these entry ids or story ids. Without `--suite`, a story not in the manifest yet is registered first (healthy Storybook; NEW entries, no signature), or reported as `not checked` with why.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `--concurrency <n>`                   | 8       | Browser pages rendering in parallel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `--retries <n>`                       | 2       | Re-render failures up to n times; a pass on retry is `flaky`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `--no-a11y`                           | off     | Skip axe.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `--link-base <url>`                   | none    | Dashboard URL; the Markdown summary links each entry to `<url>#inspect=<id>`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `--out <name>`                        | `check` | Report file name (`<store>/reports/<name>.json`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `--no-server`                         | off     | Do not hand the check to the server: when the server holds the store, refuse instead of queueing on it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `--timeout-s <n>`                     | 1800    | Seconds to wait for the server's queue to drain when the check was handed to it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `--strict-env`                        | off     | Refuse before rendering (exit 2, nothing written) when a selected baseline was approved in a different render environment ([configuration.md](configuration.md#env)). Also `env.strict` and `PXSIG_STRICT_ENV=1`. Baselines that record no environment never refuse. Not applied to `--update`. Beside a server that holds the store it refuses instead of handing the run over, or, with the env gate on warn, prints a note (see "One writer per store" below).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `--sarif <file>`                      | none    | Also write the new axe violations as SARIF 2.1.0, for code-scanning viewers, and the masks findings ([configuration.md](configuration.md#masks)): `pxsig/mask-limit` (error: masks over half the capture together, a mask on the story root covering 95% or more of the capture, or a mask that fails a [mask check](configuration.md#masks)), `pxsig/masks-changed` and `pxsig/large-mask` (warnings: masks changed; masks over 25% of a capture together), and, when entries pass while their render differs from the baseline, one `pxsig/drift` note for the run. Changes no exit code.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `--react-sarif <file>`                | none    | Also write the React alerts as SARIF 2.1.0, in a file of their own (`--sarif` stays a11y and masks): the React Compiler's, with `--since` / `--changed`, and the entries React was still committing at capture (`react.renders`). Rules `react-compiler/<rule>` (warning when the compiler skips the function, note for a finding) and `react-renders/still-rendering` (note); never `error`. The run's tool extension names the compiler and its version. Changes no exit code.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `--warn[=gates]`, `--enforce[=gates]` | config  | [Warn mode](#warn-mode) for this run.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `--update`                            | off     | Write baselines from the renders instead of checking. A person at a terminal only, after typing `UPDATE <n> BASELINES`. Every replaced baseline is snapshotted and logged. Refused without a person: exit 3; a wrong phrase: exit 1, nothing written. Outside `--kind environment`, it also sets the accepted axe rules in `a11y.json` of each entry axe ran on to that render's violations.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `--kind <word>`                       | none    | With `--update`: the kind on each log line (lower case, up to 16 characters; `record-repair` is refused: it is pxsig's own, for record repairs, which are not a review). `environment` re-takes baselines for a new render environment: it compares first (no retries; the comparison is logged in `reports/history.ndjson` like any check's) and writes only the entries that pass with a baseline from a different environment (`envMatch` `mismatch` or `unknown`). It keeps, and counts, the ones whose baseline's environment is the same or differs only in minor fields; it names each other one with why (`fails the gate`, `new: no baseline to re-take`, `did not render or could not be compared`, `its masks changed`, `its masks are blocked`). Exit 1 when it refused any, 2 when a render or a write failed. Each line carries `passed: true`, which keeps the review of a reviewed baseline it replaces ([integrity.md](integrity.md#unreviewed-baselines)). It leaves `a11y.json` as it is. |
| `--reason <text>`                     | none    | With `--update`: kept beside each log line's `ref` in `<store>/reports/decisions.ndjson` when `reports/` is git-ignored, never on the line (`via: "check-update"` says how).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `--allow-masks [ids]`                 | off     | With `--update`: also write the baselines whose masks changed ([configuration.md](configuration.md#masks)): alone, every entry's; with ids, those. Without it such an entry is not written and is named with what changed; each one written is named too. Masks no approval passes (over half the capture together, a mask on the story root covering 95% or more of the capture, or a mask that fails a [mask check](configuration.md#masks)) are never written. Not with `--kind environment`, which refuses any entry whose masks changed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

**Progress.** The check's steps print on stderr as they run: Storybook, the browser, rendering
(a bar, the count and the entry it is on), writing baselines under `--update`, the comparison
with baselines, each retry and the report. In `pretty` each step is one line, with a spinner
while it runs, then `✓` or `✗` and its time (`m:ss` from a minute); in `plain` a line at its
start and one with its time at its end (`: failed` when it failed); with `--json`, none.
Progress output does not change the `[check]` lines on stdout. A check handed to the server shows
no steps.

**The summary line.** After the report is written, one line counts the run and up to 20 lines list
the entries that did not pass and are not approved since (an approval through the server marks the
row until a check re-checks that entry, or the approval is undone), each named by its kind (0.7.8
and later; before, the line counted every entry that did not pass as `changed` and listed each as
`CHANGED`; the line of a check handed to the server also counted and listed entries approved since):

```
[check] 48 checked · 45 pass · 1 changed · 1 new · 1 error · 0 flaky · 0 skipped · a11y 0 violations (0 new) · 41.2 s total
  CHANGED components-card--default@dark                                ssim 0.962 < min 0.99
  NEW     components-badge--default@dark                               new: no baseline yet — approve its first render
  ERROR   components-chart--default@dark                               <the render's error>
```

`CHANGED` is a compared entry that failed: beyond the gate, or its masks changed or block approval;
`NEW` an entry with no baseline yet, `ERROR` an entry with no verdict to approve: the render failed,
the engine could not compare it, or its render was identical to many other failing entries', which
points at an error overlay or a blank preview, not a design change. Each is counted once, as the
first of error, new, changed that applies. `changed` always shows; `new` and `errors` only when
there are any. A check handed to the server prints
`[check] <n> checked via the server · <n> pass · <kinds> · <s> s`, where `pass` includes flaky
entries and `<kinds>` is the same `changed`, `new` and `errors` counts; an entry approved since its
verdict is in neither. The same listing follows.

**The render environment.** Each row records the environment of its render (`env`) and its
baseline's (`baselineEnv`), compared as `envMatch` (`same`, `compatible`, `mismatch`, `unknown`).
When any entry's baseline came from a different environment, one line follows the engine line,
for example `[check] env: 12 of 1074 entries rendered in a different environment than their
baseline (browser.version 141→142, fonts.probe: Inter) → pxsig doctor`, and `summary.md` gets a
line too. It is a warning; the exit code is unchanged unless `--strict-env` is given. A render
whose text was drawn in other faces than its baseline's is one of these (`fonts.used: +Arial,
−a system fallback font`, [configuration.md](configuration.md#env)); `--strict-env` fails it after
rendering, `[check] env: 1 renders drew their text in other fonts than their baselines;
--strict-env fails the run (exit 2)`. `pxsig entry` adds an Environment line to a mismatched entry.

With `--since` / `--changed`, a path the selection cannot trace selects every entry; the `check`
lines name the first ten such paths and count the rest ([ci.md](ci.md#how-selection-decides)), and
`summary.md` names the first.
Entries left out by `--since` / `--changed` keep their previous row. One with no previous row but
a baseline is recorded as unaffected (`skipped-unaffected` in the integrity ledger: ok, not yet
verified) instead of looking never-checked.

**React** (alerts only). With `--since` / `--changed`, the project's React Compiler compares the
changed files with the merge base while the entries render, as `pxsig react` does, on two worker
threads. One line follows the summary line, then each alert (at most ten):

```
[check] react: 1 files, 2 functions · 1 newly skipped by the React Compiler · 1 new findings · 0.5 s
[check]   Button (src/Button/Button.tsx): compiled at main, skipped now: Cannot access refs during render (refs, line 4). Reaches 2 entries.
[check] renders: 210 entries · 1 still rendering at capture (button--primary@dark)
```

The `renders` line comes with `react.renders`. `check.json` gets `react` (the analysis' `summary`,
`alerts`, `base` and `backend`, or `{ "skipped": "off" | "config" | "not-installed" | "failed" }`),
the history line `react` counts, and `summary.md` a "React (alerts, not blocking)" section when
there is an alert. A project that depends on React (`react` in its own or the workspace root's
`package.json` dependencies, dev or peer dependencies) but has no compiler and Babel gets one line
saying so; a project without React gets none (`pxsig doctor` names it either way). A failed
analysis says `nothing compared. The check is not affected.` None of it changes the exit code,
junit.xml or the `--sarif` file. `--no-react` (or `react: false`, `PXSIG_REACT=off`) turns all of
it off; `--update` analyses nothing.

**One writer per store.** The full check takes the store lock (`<store>/reports/.lock`). When the
pxsig server holds it, because it serves this project, the selection is queued on the server (`POST
/__pxsig/check`), the check waits for the queue to drain and reports the server's rows. The
selection (`--only`, `--modes`, `--since` / `--changed`) goes with it, `--react-sarif` is written
here, and `--warn` / `--enforce` apply to the rows the server wrote. With `--suite`, the server
checks the suite's manifest and the rows are read from its `check-<suite>.json`. `--update` and
`--no-server` refuse instead (exit 2), and so do the flags the server's check does not take, rather
than being dropped: `--out`, `--sarif`, `--no-a11y`, `--retries`, `--concurrency`, `--link-base`,
and the configuration flags `--storybook-url`, `--storybook-static`, `--storybook-config`, `--grid`,
`--min-cell-px`, `--settle-ms`, `--browser` and `--no-text` (the server renders with the
configuration it started with). So does strict env (`--strict-env`, `env.strict` or
`PXSIG_STRICT_ENV`): its refusal compares the selected baselines with the environment of this
process's browser before rendering, and the server renders with its own browser (its `--browser` /
`PXSIG_BROWSER_WS` and Playwright), whose environment this process cannot see. With the env gate on
warn, strict env is a note instead (`[check] env (warn mode): … is not applied beside the server`).
The gate variables `PXSIG_THRESHOLD`, `PXSIG_MIN_SSIM`, `PXSIG_MAX_CHANGED_PCT`,
`PXSIG_MAX_EDGE_PCT` and `PXSIG_MIN_CELLS`, when set to a value the engine reads, refuse too (a
value it ignores, such as `lots`, is ignored here too): they change pass and fail, and the server's
engine gates with the environment it started with. `PXSIG_STORYBOOK_URL`, `PXSIG_GRID`,
`PXSIG_BROWSER_WS` and `PXSIG_PLAYWRIGHT` set here, and `PXSIG_TEXT=off`, are named in a note
(`[check] not applied beside the server: …`). So is React off from `--no-react` or
`PXSIG_REACT=off`: the server's render counting follows its own configuration, and with `--since` or
`--changed` only that comparison's compiler analysis is turned off. `--update` and `--no-server`
are named alone, as before; the other refusals are named at once, each with what to
do, for example `<the server>: --sarif, PXSIG_THRESHOLD cannot run beside it. Run without --sarif;
unset PXSIG_THRESHOLD, or stop the server and run again.` The notes are printed again after the
result lines, so the end of the log has them. When another check holds the lock, the check exits 2
and names it. A lock whose process is gone is stale and taken over; a live holder whose heartbeat
stopped more than 10 minutes ago can be taken over by a person typing `TAKE OVER`
([monorepo.md](monorepo.md#store-layout)).

**Storybook.** When `storybook.url` does not answer and `storybook.staticDir` holds a Storybook build
(`index.json` and `iframe.html`), the check serves that folder itself on a free 127.0.0.1 port. A
Storybook that answers with a broken index is a setup error, never replaced.

Steps: select entries, refuse to run against an unreachable or broken Storybook, render, trim,
check with the engine, retry failures, compare accessibility with its baseline, write reports,
update the integrity ledger. Writes `check.json`, `summary.md` and `junit.xml` in
`<store>/reports/`. Output is plain log lines; `--json` is not supported here (read
`check.json`).

Exit: 0 pass, 1 at least one entry changed, is new or failed to render (or, with
`enforcement.gates.a11y: "enforce"`, has new axe violations;
[configuration.md](configuration.md#enforcement)), 2 setup error. Under [warn mode](#warn-mode), `advisoryExit`
where only warned gates would have failed. With `--strict-env` and the env gate on warn, the check
renders anyway and lists the baselines it would have refused.

## Approvals

### `pxsig approve`

The guarded way to accept many changes at once. Every approval, from any surface, is logged in
`<store>/approvals.ndjson` with when, how, the batch, the decision's reference (`ref`), the git
HEAD, and the sha256 of the baseline before and after; an approval of an entry whose masks
changed has `kind: "masks"` and `masks` (`{ added, removed, grew, moved, count }`, selectors),
from every surface. The dashboard's Approve story leaves such an entry out, to be approved on its
own. A width group's approval ([server.md](server.md#width-groups)) logs one line per width, all in
one batch, each with `group` (the group, `<story>[__<state>]@<mode>`) and `viewed` (whether the
dashboard reported that width viewed before the approval). A record repair is logged with `kind: "record-repair"` ([Record repairs](#record-repairs)). The replaced baseline is kept in
`<store>/history/<batch>/`. A reason (`plan --reason`, `check --update --reason`) never goes on the
line: it stays on the machine, in `<store>/reports/decisions.ndjson` beside the line's `ref`, and
only when `reports/` is git-ignored (every store `pxsig init` made); otherwise the command prints
`Reason not kept: <store>/reports/ is not git-ignored. pxsig doctor shows the fix.` (or, when git
fails, `Reason not kept: git could not say whether <store>/reports/ is git-ignored (<why>). …`) and
the approval goes through all the same ([decisions.md](decisions.md#reasons-stay-on-the-machine)).

Approvals are a person's: in the dashboard, or with `pxsig approve` in a terminal. The server
refuses an approval posted without the dashboard link's cookie or the CLI's token; this is a
guard, not authentication (see [server.md](server.md#guards)). Who must review a
baseline change in a pull request is set by the code host: see [codeowners.md](codeowners.md).

| Subcommand                                                              | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plan <ids…> --reason "…"`                                              | Classify each changed entry as a `colour` change (content in place) or a `shape` change (moved, added, removed, resized). Shape changes are blocked unless named in `--allow-shape id,id`. An entry whose masks changed is its own class, `masks`, whatever its pixels: blocked unless named in `--allow-masks id,id` (and, for a shape change, `--allow-shape` too); masks no approval passes (over half the capture together, a mask on the story root covering 95% or more of the capture, or a mask that fails a [mask check](configuration.md#masks)) are always blocked. Stale verdicts and entries not in state `changed` or `new` are blocked. Pins the sha256 of every render and baseline. Writes `<store>/reports/approval-plan.json`. Safe for anyone.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `plan --component <text>` / `plan --all-changed`                        | Select the changed entries by id text, or all of them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `plan --new [--first-baselines]`                                        | Select the NEW entries: no baseline yet, with a latest render. With nothing to compare, each is a shape change: blocked unless named in `--allow-shape`, or allowed all at once by `--first-baselines`. Combines with the selections above.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `apply [plan]`                                                          | A person at a terminal only. Needs the server, and no check running. Refuses the whole plan if any render changed since planning, an entry is no longer in the manifest, or the plan is older than 24 hours. Asks for `APPROVE <n> ENTRIES`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `log [--limit 10] [--trace]`                                            | Approvals by batch. `--trace` adds, from git, the commit that added each batch's log lines (`not committed` until then) and the pull request that merged that commit: the first merge after it on HEAD's first-parent line (`Merge pull request #12`, GitLab's `See merge request !12`), or the commit's own squash subject (`… (#12)`). It shows no names or emails, with or without `--trace` (no By column; a `by` on a line written before 0.7.6 is never shown): the commit and the PR say who.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `undo <batch>`                                                          | Restore the baselines a batch replaced; move first baselines it created to `<store>/trash/`. A person at a terminal only; takes the store lock (stop `pxsig serve` first when it serves this project: it holds the lock). Uses `<store>/history/<batch>/` when this machine has it, else git (below). An entry approved again in a later batch is refused, so that approval is never reverted silently: undo the later batch first. Exits 1 when any entry was refused. An entry whose baseline changed since the batch logged it (neither the bytes it approved nor the ones it replaced) is refused. A snapshot the batch logged no line for is restored only for an approval a crash cut short (what `verify` lists as interrupted), or when the baseline file is gone; the bytes that crash wrote are not recorded, so an edit made after it is not detected. A review in the batch (Mark reviewed) wrote no baseline, so none is restored: it is listed as taken back (`unmarked`), logged with `from: "none"`, its record in `reports/review.json` removed, and not re-checked. The entries of the store's suite manifests count too (a width group's batch, [server.md](server.md#width-groups)); those it restores or moves to trash/ are not re-checked here: the output names the `pxsig check --suite <name> --only <ids>` that re-checks them, and `--json` lists it in `suiteRecheck` (`[{ suite, ids, command }]`). |
| `verify [--no-strict] [--since <ref>] [--suite <name> \| --all-suites]` | Baselines whose bytes differ from their last logged approval, and baselines with no approval logged. **Strict by default** (0.4.0): a baseline with no log line fails, with the entries named and the exact `--adopt` command; `--no-strict` reports it without failing. An entry with no baseline yet is not counted. A baseline written by an approval that stopped before its log line (a crash) is listed as `interrupted`, with `approve undo <batch>` as the next step, not as written outside the trail; approval-log lines a crash cut short are left out and counted (`torn`). `--since <ref>` also fails when the log at the merge base with `<ref>` is not a byte prefix of today's (lines removed or changed: the log is append-only), or when there is no merge base (exit 2 when `<ref>` is not a commit). `--suite` verifies one suite; `--all-suites` the main manifest and every suite, listing a suite whose manifest is not in the checkout (git-ignored) as not committed. Exits 1 on a mismatch, an interrupted approval, a baseline with no log line (strict), a repaired record that differs from its image, or a failed `--since`. With the verify gate on [warn](#warn-mode), only the baselines with no log line are warned. Writes no baseline (with a gate on warn configured, it appends a readiness line); any caller.                                                                              |
| `verify --adopt [--suite <name> \| --all-suites]`                       | A person at a terminal: log the current baselines as the starting point, after typing `ADOPT`. Takes the store lock (stop `pxsig serve` first when it serves this project: it holds the lock). For baselines from before pxsig kept a log.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `repair-records [--dry-run \| --yes]`                                   | Baselines whose record and image come from different renders (`baseline-pair-mismatch` in `pxsig doctor`): lists the entries whose record may be written again from their own image, each with why it qualifies, and the others, each with every condition it fails ([Record repairs](#record-repairs)). The list is kept as `<store>/reports/record-repair-plan.json`. Without `--yes` (or with `--dry-run`) it writes no baseline: anyone, assistants included. `--yes`: a person at a terminal, from a list printed in the last 24 hours; takes the store lock, lists again, and writes only the listed entries still eligible with the bytes they had. Approves no change. Exits 1 when a listed entry was not written.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

`--reason` needs at least eight characters. The plan file holds it only when `reports/` is
git-ignored (otherwise `Reason: not kept (reports/ is not git-ignored)`, or the git error when git
could not say). `apply` prints it, or, for a plan without one, `none in the plan (not kept when it
was made)` once `reports/` is git-ignored; it prints the "Reason not kept" line only while
`reports/` is not git-ignored (or git cannot say), and sends each entry to the server, which writes
it (a NEW entry gets its first baseline, logged with `before: null`) and keeps the reason beside the
line's `ref`. `log` shows a batch's reason from the local file (any of its lines' `ref`), else the
reason a line written before 0.7.6 carries, else nothing: a clean clone shows none. An undo line
carries `undo: { in: "terminal" | "dashboard", from: "snapshot" | "git" | "none" }` (`none`: the
undo of a review, which restores nothing); the undone batch is in
its name (`<batch>-undo`).

**Undo on another machine.** `<store>/history/` is not committed, so a teammate or CI does not have
it. Then `undo` reads each approval line's `gitHead` (the HEAD when it was approved) and `before`
(the sha256 of the replaced baseline), and restores the file from that commit, or else from the
newest commit in the file's history whose bytes hash to exactly `before`. A file no commit can
match is refused and left as it is.

### Record repairs

A baseline holds a record (the signature the gate reads) and an image (what the dashboard shows).
`pxsig migrate` before 0.7.7 packed each old record with the old store's image without checking
that they were one render; such a pair reads `baseline-pair-mismatch` in `pxsig doctor`
([integrity.md](integrity.md#setup-problems)). `pxsig approve repair-records`, or the dashboard's
record repair, writes such an entry's record again from its own image only when all of these hold.
In the dashboard, Review records to repair in the coverage banner opens Review Stories on "Records
to repair": each eligible entry with a check row is a card that opens the inspector, and Repair
`<n>` records above them (the dashboard link) repairs the eligible entries on screen. The repaired
entries are then queued for a re-check, which writes no baseline. The conditions:

1. the record and the image differ (the image, captured as `capture` would at the record's grid,
   does not have the record's `sha256`);
2. the latest render is the baseline image, pixel for pixel (8-bit RGBA and size, as the engine
   reads them; its PNG encoding may differ);
3. the latest render passes the current record under every rule except the colour rule (the gate
   as 0.7.6 had it: the engine's check with `color: false` on every gate layer);
4. the entry's approval log holds only `pxsig migrate` lines, and its bytes are the ones the last
   of them logged.

The record is captured from the image with the entry's settings (`grid`, `minCellPx`, `detail`);
the image, the masks, every other header key and section stay byte for byte, and no threshold,
mask or config changes. The safe repairs never run it. Each written baseline is snapshotted in
`<store>/history/<batch>/` (`approve undo <batch>` puts it back) and logged as a person's line of
its own kind, with the file's sha256 before and after (as every line) and the record's:

```json
{
  "at": "…",
  "id": "button--primary",
  "via": "cli",
  "batch": "<time>-cli",
  "ref": "d_…",
  "kind": "record-repair",
  "gitHead": "…",
  "before": "<sha256 of the file before>",
  "after": "<sha256 of the file after>",
  "recordBefore": "<the record's sha256 before>",
  "recordAfter": "<the record's sha256 after: the image's>",
  "pxsig": "<version>"
}
```

A record repair is not a review: the entry stays unreviewed as it was (`by: migrate`, also after
`approve undo` of the repair's batch), and the
entries that are not eligible go through review one at a time. `pxsig approve verify` accepts the
line, and fails an entry whose last line is a record repair while its record does not match its
image.

## Integrity

### `pxsig doctor`

Integrity per component, and the safe repairs. See [integrity.md](integrity.md#pxsig-doctor).

```
pxsig doctor [--component text] [--status code,…] [--ci] [--fail-on error|warn|info] [--offline] [--limit 40]
pxsig doctor --repair [--only actions] [--apply] [--prune] [--stale]
```

| Flag                            | Meaning                                                                                                                                                                                                                      |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--component <text>`            | Components whose name contains this text.                                                                                                                                                                                    |
| `--status <code,…>`             | Only these integrity codes.                                                                                                                                                                                                  |
| `--ci`                          | Fail only on error-severity codes (the same as `--fail-on error`).                                                                                                                                                           |
| `--fail-on <error\|warn\|info>` | The lowest severity that makes the exit 1 (default `warn`).                                                                                                                                                                  |
| `--offline`                     | Do not fetch the Storybook index; scan the story files instead.                                                                                                                                                              |
| `--limit <n>`                   | Components shown (default 40).                                                                                                                                                                                               |
| `--repair`                      | Plan the safe repairs (a dry run).                                                                                                                                                                                           |
| `--only <actions>`              | Only these repairs: `register`, `recheck`, `restore-baseline-image`, `convert-legacy`, `log-torn` (which runs only when named).                                                                                              |
| `--apply`                       | Run the planned repairs. Takes the store lock, or runs in the server's queue when the server holds the store. `restore-baseline-image` and `convert-legacy` run only for a person at a terminal (otherwise planned blocked). |
| `--prune`                       | With `--repair --apply`: move orphans to `<store>/trash/`. A person at a terminal, after a typed phrase.                                                                                                                     |
| `--stale`                       | Also re-check stale verdicts (left out by default).                                                                                                                                                                          |

Exit: 0 nothing at or above `--fail-on`, 1 findings at or above it (`advisoryExit` with the doctor
gate on [warn](#warn-mode)), 2 a setup error or usage, 3 `--prune`, `log-torn`,
`restore-baseline-image` or `convert-legacy` (named in `--only`, with `--apply`) without a person
at a terminal. The details list has an `Enforcement` row: each gate not enforced, and until when.
The verdict line agrees with the exit: when findings below error fail `--fail-on`, it counts them
("2 findings at or above --fail-on warn, 0 errors") instead of "No errors". When every finding is a
new entry (`unbaselined`, as after a first check), Next is `pxsig serve`, to review them, not
`--repair`. With nothing at `storybook.url`, doctor reads the index of the build in
`storybook.staticDir` (the one `check` serves), shown as `index: Storybook build (<folder>)`.

The details list has a `Masks` row: every `[data-volatile]` element is masked wherever it renders
(a component sets it, so it is not listed per project), how many selectors the config adds, and
how many baselines record masks. When the config sets `capture.ignore` or `capture.addIgnore`, a
Masks table follows with each selector and the layer that set it (`workspace defaults` or
`project config`, as in `pxsig config`). `--json` has the same as `masks: { attribute, note,
config: [{ selector, source, layer }], baselines, recorded }`. Information only: never the exit.

Before a manifest exists (a fresh `pxsig init`), `doctor` prints a setup preflight instead: the
engine binary and its version (as `pxsig --version` finds them), the Playwright package that
resolves and its version, whether Playwright's Chromium is at its `executablePath()` (a file check;
no browser starts), the configured `storybook.url` and `storybook.staticDir` (as config; nothing is
fetched), and the assistant marker. Then the error once, and `pxsig manifest` as the next step;
exit 2. With `--json`: `{ error, preflight: { engine, playwright, chromium, storybook, agent },
next }`. The MCP tool `pxsig_doctor` answers the error with the same `{ preflight, next }`. No
path in it is absolute (one would name the user): each is relative to the workspace, else `~/…`
under the home folder, else a label (`bundled (@pxsig/cli-<os>-<arch>)`, `PXSIG_BIN (pxsig)`,
`Playwright's Chromium`); `pxsig config --json` has the engine's absolute path. `doctor --json`'s
`machine.settings` and `machine.tokens` are the same way: relative to the workspace, else `~/…`, else
relative to the workspace with `../`.

## Server, MCP, reports

| Command                                                                                                                                                      | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pxsig serve [--port 6070] [--watch] [--no-open] [--tab name] [--project a,b] [--debug]`                                                                     | The server and dashboard for the workspace. See [server.md](server.md). Started by a person at a terminal, it prints the dashboard link (approving from the dashboard needs it once per browser; [server.md](server.md#guards)). `--debug` prints every program it starts ([platforms.md](platforms.md#programs-pxsig-starts)). The dashboard is `PXSIG_DASHBOARD_DIR` if set and built by this pxsig version; else, when a served project sets `dashboard.ui`, its `pxsig dashboard build` output if that is newer than the adapter's files and from this pxsig version; else the prebuilt one, with a line saying which command builds the missing or stale one. A build from another pxsig version, or one that records none, is stale (`pxsig doctor`: `dashboard-stale`); run from a git checkout of pxsig, so is a build whose commit has other dashboard sources than the checkout's HEAD, or with other uncommitted changes than the checkout's, and a prebuilt dashboard out of date that way is served with a line naming `pnpm build:dashboard`. Serve never builds.                                                                                                              |
| `pxsig serve --link [--open] [--copy]`                                                                                                                       | A fresh dashboard link from the running server, printed for a person at a terminal (exit 3 when piped, in CI or under an assistant's marker; exit 2 when no server runs). 5 minutes to access it; it works once. Once opened, that browser can approve, with no time limit, until the server stops or the browser closes. `--open` also opens it in the default browser (macOS and Linux; on Windows it is only printed). `--copy` also copies it to the clipboard and says so (macOS and Linux; opt-in, since any program can read the clipboard).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `pxsig mcp`                                                                                                                                                  | The MCP server on stdio. See [mcp.md](mcp.md); `pxsig setup` prints each assistant's entry.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `pxsig report [--out dir]`                                                                                                                                   | A static dashboard for one project, which opens from disk. Default `<store>/reports/site/`. Exits 2 on any error.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `pxsig report <id> [--full] [--keep-id] [--no-image]`                                                                                                        | A gate report for one entry, for an issue on hydrotik/pxsig when the gate got it wrong ([gate-issues.md](gate-issues.md)): the text, one image (baseline, render and diff, cropped to the changed regions; `--full`: the whole capture) or with `--no-image` the changed regions and their average colors, in `<store>/reports/gate-report/<id>/` (`report.md`, `report.json`, `image.png`), and the link to the prefilled issue form. The story id is `entry-1` unless `--keep-id`. Opens no network connection and posts nothing. Exits 2 when there is nothing to report.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `pxsig snapshot [--out file] [--project a,b]`                                                                                                                | A read-only summary of the committed store for a Storybook deployed to a shared server ([team.md](team.md)): per entry, its baseline, last approval (date, event, PR, commit, colour or shape), render environment and accepted a11y rules; per story, the history by batch. Reads the store and git only. Never `by`, `via`, a reason (`reason` is always `null`; `reports/decisions.ndjson` is never read), names, emails, paths or images. In a shallow clone no approval's PR or commit is shown (`shallow: true`; the top-level `commit` is HEAD), never a wrong one. Every project by default. Without `--out`, the JSON on stdout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `pxsig dashboard build [--ui path] [--out dir]`                                                                                                              | Rebuild the dashboard on this project's design system through a UI adapter (`--ui`, else `PXSIG_UI_ADAPTER`, else `dashboard.ui`, else `hydrotik` when `PXSIG_DS_SOURCE` is set, else the built-in `plain`), with the project's own Vite (`vite`, `@vitejs/plugin-react`, `@vanilla-extract/vite-plugin`, `react`, `react-dom` installed). Run it in the folder of that `pxsig.config.json`. Default output `node_modules/.cache/pxsig/dashboard`, which `pxsig serve` then uses (below); `--out` writes elsewhere (serve it with `PXSIG_DASHBOARD_DIR`). Refused, with the migration notes, when the adapter's `conformance.json` records an older major UI contract version ([ui/contract-changes.md](ui/contract-changes.md)); an older minor builds and says what falls back. See [ui/build-adapter.md](ui/build-adapter.md).                                                                                                                                                                                                                                                                                                                                                            |
| `pxsig dashboard gaps [--ui path] [--json]`                                                                                                                  | What the adapter covers of the UI contract: missing, partial and bespoke components and the dashboard files each affects. Also the UI contract version the adapter is written for against this pxsig's ([ui/contract-changes.md](ui/contract-changes.md)). Exit 1 when a required component is missing, its `conformance.json` is malformed, or it is written for an older major contract version.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `pxsig dashboard check [--ui path] [--build dir] [--out dir] [--reference dir] [--themes dark,light] [--only feature,…] [--compare dir] [--strict] [--json]` | Every dashboard feature's screens on the adapter build (default `node_modules/.cache/pxsig/dashboard`), from sample data that ships with pxsig, in each theme, with Playwright's Chromium: a gallery beside the prebuilt reference dashboard, the region rules an adapter may not change (one line, one size per row, the copy's casing, one way to show a tone: each finding names the element and fails the check), axe and layout findings (overflow, clipping, control rows, frame edges, overlap) and alignment findings on each screen (advisory; `--strict` fails on any), page errors; with `--compare <dir>`, each screen against an earlier check's output, by the engine (advisory). Reads no project data; writes only `--out` (default `node_modules/.cache/pxsig/dashboard-check`). Exit 1 when a screen does not render, breaks a region rule, or the top bar has a finding (`--strict`: also axe, layout or alignment findings); 2 with no build, no Chromium, or an adapter for an older major contract. See [ui/build-adapter.md](ui/build-adapter.md#verify).                                                                                                             |
| `pxsig dashboard parity --storybook dir [--ui path] [--build dir] [--out dir] [--themes list] [--json]`                                                      | Each contract component the adapter's `conformance.json` pairs with a story of its design system (`parity`), rendered beside that story in one Chromium, both themes, and compared element by element: box model, font, the rendered alignment of a dot or icon on its label's capitals (not colour). Needs the design system's built Storybook (`--storybook`, the folder holding `iframe.html`) and the project's Vite to build the parity page (or `--build`). Writes `summary.md`, `report.json` and screenshots to `--out` (default `node_modules/.cache/pxsig/dashboard-parity`). Exit 1 on a difference its pair does not expect or a pair that did not render, 2 on a setup problem. See [ui/build-adapter.md](ui/build-adapter.md#source-parity).                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `pxsig cat <file> [--image out.png]`                                                                                                                         | Print a baseline's header as JSON (git's textconv for `*.psig`), then, for a `.psig` with a `boxes` section (its text record), `--- boxes: <n> runs` and each run's string JSON-quoted, one a line, so `git diff` shows a copy change. `--image` writes a `.psig`'s baseline image.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `pxsig browser start [--image tag] [--port 3000] [--platform linux/amd64]`                                                                                   | Run Playwright's browser server in the pxsig container image, published on 127.0.0.1 only, and record its endpoint, image and digest in `node_modules/.cache/pxsig/browser.json`. Then render there (`--browser ws://127.0.0.1:3000/` with the server stopped, or start the server with `PXSIG_BROWSER_WS`). The default image is `ghcr.io/hydrotik/pxsig:<this pxsig>-pw<v>`, `<v>` being the Playwright version pxsig's images are built for ([container.md](container.md#mode-ii-only-the-browser-in-the-container)) with the project's Playwright major.minor, the highest patch when several; exit 2 when none has it (the error names the built versions and `--image`). `--image` overrides it. `--platform linux/amd64` (or `capture.browserPlatform`) runs the image as amd64, as CI renders, also on an arm64 machine where it otherwise runs natively as arm64; `linux/arm64` is the only other value. Exit 2 without the docker CLI or its daemon, for another `--platform` value, or when a local copy of the image for another platform is in the way (the error names `docker image rm <image>`). See [container.md](container.md#mode-ii-only-the-browser-in-the-container). |
| `pxsig browser stop`                                                                                                                                         | Stop the recorded browser container and remove its record.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `pxsig browser status [--json]`                                                                                                                              | The recorded container: endpoint, image, digest, Playwright, platform, running or not; warns when the project's Playwright is not the image's major.minor. Nothing recorded: exit 0 without starting docker. `browser start`, `stop` and `status` are the only commands that start `docker` ([platforms.md](platforms.md#programs-pxsig-starts)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

## The engine binary

The `pxsig` binary from `crates/pxsig-cli`. The npm CLI finds it through `PXSIG_BIN`, the
platform package, or a source checkout's `target/release/`. It takes `-j, --threads <n>`
(`PXSIG_THREADS`) on every command. Exit: 0 pass, 1 visual regression, 2 usage, IO or validation
error.

| Command                                                                                                                                                                                                                                                                                                                                      | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `capture <png> [--out file] [--grid 64] [--detail]`                                                                                                                                                                                                                                                                                          | Write a baseline from one render. `--out` ending in `.psig` writes a container with the render as its image; otherwise a spec v1 `.pxsig.json`. Default: `<png stem>.psig`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `compare <png> <baseline> [--out-dir dir] [--json] [gate flags]`                                                                                                                                                                                                                                                                             | Compare one render with one baseline. Writes `<stem>.diff.html` and `<stem>.diff.png`. Weighs the render's masks record as `check` does: a masks change fails it (exit 1).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `check --manifest m --png-dir d [--root r] [--only ids\|@file] [--out-dir d] [--json\|--format human\|json\|junit\|markdown] [--artifacts all\|failed\|none] [--no-artifacts] [--cache dir] [--history file] [--history-extra json\|@file] [--enforcement json\|@file] [--base-png-dir d] [--tolerance 16] [--env json\|@file] [gate flags]` | Batch check of every manifest entry's `<png-dir>/<id>.png`, in parallel. `--history-extra` adds an object's keys (a full check's `react` counts) to the history line, never replacing its own. `--env` (an env plan, as `baseline` takes) names each render's environment: a row's text record is compared with its baseline's (`textDiff`, labels only) only when the two environments are the same; otherwise the row says `env-differs`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `baseline --manifest m --png-dir d [--root r] [--only …] [--no-detail] [--env json\|@file] [--allow-masks[=ids]] [--json]`                                                                                                                                                                                                                   | Write a baseline for every entry. A render's text record beside it (`<id>.boxes.json`) becomes the `.psig`'s `boxes` section, and its masks record (`<id>.masks.json`) the header's `masks` (`[]` with none). An entry whose masks differ from the baseline it replaces is refused and named (`masksChanged` in the JSON) unless `--allow-masks` names it (alone: every entry); masks no approval passes (over half the capture together, a mask on the story root covering 95% or more of the capture, or a mask that fails a [mask check](configuration.md#masks)) are never written ([configuration.md](configuration.md#masks)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `diff <a.png> <b.png> [--tolerance 16] [--mask out.png] [--json]`                                                                                                                                                                                                                                                                            | Full-resolution pixel diff: changed pixels and change regions.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `affected --manifest m [--root r] [--since main] [--files a,b] [--json]`                                                                                                                                                                                                                                                                     | Entries a change can affect: each changed path is classified ([ci.md](ci.md#how-selection-decides)); baselines and store records select their entries, the import graph ([ci.md](ci.md#what-counts-as-an-import)) selects story files, and a path nothing traces selects all. JSON: `all`, `reason`, `changed`, `ids`, `traced` (without the fail-safe or unresolved imports), `storyFiles`, `graphFiles`, `mergeBase`, `warnings`, `files`, `baselines`, `records`, `removed`, `failSafe`, `ignored`, `otherSuites`, `unresolved`, `remote`. With `--json`, each `graph` file also lists the `entries` it reaches.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `report --input check.json [--format markdown\|junit] [--link-base url] [--out file]`                                                                                                                                                                                                                                                        | Markdown summary or JUnit from a check result.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `trim <dir> [--only …] [--pad 16] [--tolerance 8] [--json]`                                                                                                                                                                                                                                                                                  | Crop renders to content (right and bottom), in place.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `pack <record> --out x.psig [--image png] [--entry json]`, `pack --plan plan.json [--json]`                                                                                                                                                                                                                                                  | Pack spec v1 records and images into `.psig` files, reading each back to prove it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `cat <file> [--image out.png]`                                                                                                                                                                                                                                                                                                               | Print a baseline's header.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `attach <psig> <png> [--json]`                                                                                                                                                                                                                                                                                                               | Add an image to a `.psig` that has none. Refuses one that has an image; verifies the signature is unchanged. Keeps every other section (`boxes`, or one a later version adds) byte for byte.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `pairs --manifest m.json [--root dir] [--only ids] [--png-dir dir]`, `pairs --plan plan.json`                                                                                                                                                                                                                                                | Each `.psig` baseline's record against its own image (`--plan [{ id, sig, image? }]`: those records, a `.psig` or a spec v1 `.pxsig.json`, each against `image` when given): the image captured at the record's grid, its `sha256` (`image`) and whether it is the record's (`match`), the image's pixel hash (`pixels`) and, with `--png-dir`, the latest render's (`latestPixels`). JSON on stdout; reads only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `rerecord --manifest m.json [--root dir] --plan plan.json`                                                                                                                                                                                                                                                                                   | Write each planned entry's record again from its own image (`--plan [{ id, expect }]`, `expect` the file's sha256 when planned), with the entry's grid policy and detail setting. Keeps the image, the masks, every other header key and section byte for byte; refuses a changed file, one without an image and one whose record already matches. `pxsig approve repair-records` drives it ([Record repairs](#record-repairs)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `react-plan --manifest m --cache dir --options json\|@file [--root r] [--since main\|--files a,b\|--all] [--out plan.json]`                                                                                                                                                                                                                  | React analysis, first step: the changed module files that reach an entry (not `react.exclude`; Flow files skipped; at most 300), and for each side, the merge base and now, its content hash, whether `<store>/cache/react` has it, and the text to compile when it does not. `--options` is `{ "key": { backend, compiler, babel, options }, "exclude"?: [globs] }`. `--all`: every module file that reaches an entry, with no comparison. With `--out`, prints only the counts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `react-diff --plan plan.json --results results.json --cache dir --out react.json [--read-only]`                                                                                                                                                                                                                                              | React analysis, second step: compares each function's React Compiler result at the merge base and now, writes the new results to the cache and the report to `--out`, and prints `{ summary, alerts }`. Alerts only: the exit code is 0 whatever it finds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `react-compile`                                                                                                                                                                                                                                                                                                                              | The built-in React Compiler (`oxc_react_compiler` 0.143.0, the React Compiler's Rust port; in engines built with the `react-oxc` feature, which the release turns on). Used by the compiler analysis with `react.compiler: "oxc"`; `{ "files": [] }` answers its version only. `{ options: { compilationMode?, target?, environment?, lint? }, files: [{ path, text, parser }] }` on stdin; `{ compiler: { name, version }, warnings, results }` on stdout, one result per file in order, in the Babel worker's shape: `{ functions }` or `{ error: "compiler-error" }`. Each batch runs in a child process: a file that crashes the compiler is `compiler-error` and the others still compile. An `environment` key the built-in compiler has no field for is left out with a warning. Exit 2 for a bad request, or an engine built without the feature.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `group --input group.json [--json]`                                                                                                                                                                                                                                                                                                          | The "same change?" verdict on a group of entries (a story's widths), with no AI: `same`, `different` or `unsure`, its `confidence` (`high`, `medium`, `low`), one sentence (`say`) and the evidence per member (colour swaps, the elements that changed and how, text changes and reflow, colour or shape). A `different` verdict names the member to open on (`openOn`); an `unsure` one says why (`unsure`: no text record, truncated records, another or an unknown environment, changed pixels outside every recorded element, colour swaps that cover too little, an element that changed at one member and is not matched unambiguously at another (elements are matched by a key or by their tag and text (a text run's tag is the element holding it), never by their place in the page; no key or text, none or several with its text, a box that does not fit, or its own place holding other text, is unmatched), or a member with nothing to compare: no baseline, no render, a state other than `changed` or `unchanged`). Input: `{ "members": [{ "label": "390", "state": "changed" \| "unchanged", "sig": "<baseline>.psig", "png": "<render>.png", "env"?: "<env id>" }], "tolerance"?: 16, "movePx"?: 0.5, "root"?: "." }`, members in the group's order; the render's `<id>.boxes.json` and `<id>.masks.json` beside its PNG are read, and the text records are used only when `env` is the baseline's environment. It informs and never decides: no approval or gate reads it, and the exit code is 0 whatever it says (2 for input that is not a group). |
| `serve`                                                                                                                                                                                                                                                                                                                                      | The engine as a long-lived process: one JSON request per line on stdin, one response per line on stdout. Methods: `ping`, `capture`, `compare`, `check`, `baseline`, `trim`, `diff`, `affected`, `react-plan`, `react-diff`, `group` (the commands' parameters), and `perf`: the performance signature's statistics (robust range, rank test, hardening; `{ timings, counts }` in, one verdict or `{ error }` per item out), which nothing calls yet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `detail-sweep --input pairs.json`                                                                                                                                                                                                                                                                                                            | Raw data for calibrating the detail channel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

Gate flags: `--threshold`, `--min-ssim`, `--max-changed-pct`, `--max-edge-pct`, `--min-cells`,
`--no-detail`, with environment variables `PXSIG_THRESHOLD`, `PXSIG_MIN_SSIM`,
`PXSIG_MAX_CHANGED_PCT`, `PXSIG_MAX_EDGE_PCT`, `PXSIG_MIN_CELLS`. Each entry's gate is resolved
in this order, last wins: built-in defaults, the manifest's `gate` (the project config), the
environment, the flags, and the story's own `parameters.pxsig.gate`. A story gate is never
overridden by anything run-wide. `--root` falls back to
`PXSIG_ROOT`; `capture --grid` to `PXSIG_GRID`.
