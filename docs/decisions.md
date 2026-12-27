# Design decisions

Each decision with the reason for it and what it costs.

## Gate on signatures, not on full-resolution pixels

**Decision.** The gate compares compact RGB signatures on a square grid with SSIM as the main
metric, backed by the changed-cell rules, the detail channel (full-resolution tiles) and the color
rule. By default the grid is adaptive: one cell per `minCellPx` (8) pixels of the render's longest
side, at least 16 and at most `grid` (64) cells a side. The edge map is a rule only when
`maxEdgePct` is set; the perceptual hashes are reported, not gated.

**Why.** Full-resolution pixel comparison fails on noise that nobody can see: anti-aliasing, font
hinting, sub-pixel layout. Averaging into cells removes that noise and keeps layout and colour.
SSIM catches structural change; the cell rules localise it and catch what SSIM smooths over.

**Cost.** A coarse grid can average away a thin change. The detail channel (sparse, full-resolution
tiles with edge energy) covers borders, strokes and icons; the adaptive grid keeps cells at most
`minCellPx` wide on a render up to 512 px (64 × 8) on its longest side. Those rules read luminance, so a small area changing hue at about
the same lightness (a badge's tint) passed them all: the color rule (0.7.7) compares CIEDE2000
color over flat areas of the full-resolution baseline image and over the signature's cells
([spec.md](spec.md#the-color-rule)).

## Pack the baseline image with its signature

**Decision.** One `.psig` file per entry holds the signature and the full baseline image.

**Why.** A reviewer needs to see the baseline, and a signature alone cannot show it. Two files per
entry drift apart: one gets deleted, renamed or left behind. One file cannot. The raw signature
bytes are also smaller than the base64 JSON form, and every section carries a sha256.

**Cost.** Stores are larger than signature-only stores. The image is no longer only for display
and review: since 0.7.7 the color rule's flat-area check reads it, and a passing check compares the
render with it to count drift (`differs`). The other rules read the signature and the detail
channel's tiles.

## Stores live with the project under test

**Decision.** Each project keeps its store in its own folder (`.pxsig/` by default). The tool's
install holds no state.

**Why.** Baselines belong to the code they describe: they move, branch and get reviewed with it.
A tool folder that also holds state only works in the one repository it sits in.

## A committed registry, not a scan

**Decision.** A monorepo lists its projects in `pxsig.workspace.json`.

**Why.** A scan cannot tell a project that was never set up from one whose config was deleted. A
committed list makes adding or dropping a project a reviewed change, and lets every surface agree
on the same set.

## One install per repository

**Decision.** One root install serves every project. A nested install hands over to the root one.

**Why.** Signatures and gate results must come from one engine version. Two installs in one
repository could write baselines the other reads differently.

## Config in layers

**Decision.** Story parameters, then CLI flags, environment, project config, workspace defaults,
built-in defaults. Objects merge; modes replace.

**Why.** Shared settings belong once in the workspace file; a project overrides what differs; a
story overrides what only it needs. Modes are a set, so merging two sets would produce modes
nobody declared.

## A Rust engine

**Decision.** Signatures, metrics, the gate and batch checks run in Rust (`pxsig-core`,
`pxsig-cli`). Orchestration stays in Node.

**Why.** The engine is CPU-bound and runs over thousands of renders; Rust runs it in parallel on
every core with no garbage collector in the way. The browser side (Playwright, Storybook) lives in
Node, where those tools live.

## Render with Playwright, deterministically

**Decision.** Fixed viewport at device scale 1, reduced motion, a stylesheet that freezes
animations and hides carets, a seeded `Math.random`, fonts awaited, then a wait until the layout
stops moving.

**Why.** A pixel gate is only as good as its renders. Animation, carets, random data and late fonts
are the usual sources of false failures. `Math.random` is seeded rather than constant so ids made
from it stay distinct, and each story renders from a seed made from its id so, in the usual case,
what it draws while rendering does not depend on the stories rendered before it (the exceptions are
listed in `packages/pxsig/src/lib/capture/seeded-random.mjs`). Waiting for layout stability instead
of a fixed delay handles components that measure themselves.

## The doctor never writes signatures or approves

**Decision.** Integrity reports gaps and repairs only what it can prove: registering a story
without a signature, re-checking, restoring a missing image only from a render that passes the
existing signature's gate, and converting a legacy `.pxsig.json` baseline to `.psig` (the same
record, with its latest render as the image) only when that render passes its gate; the old file
moves to the store's `trash/`. Pruning moves files and needs a person.

**Why.** A repair that could change a baseline would be an approval nobody made. Tools that fix
coverage must not be able to hide a regression.

## Approvals are logged and reversible

**Decision.** Every approval, from any surface, snapshots the old baseline and logs when, how, the
decision's opaque reference (`ref`), and the hashes before and after. Bulk approval classifies colour versus shape changes, pins
render hashes, and needs a person at a terminal. The MCP server cannot approve: of the decisions, the
server takes only `reject` and `unreview` (and their accessibility forms) with the MCP server's token; an approval needs
the dashboard link or the CLI's token, which `pxsig approve apply` sends after its
person-at-a-terminal check. That is a guard, not authentication ([server.md](server.md#guards)).

**Why.** A baseline change is the one thing pxsig must never do silently. A log with hashes makes
an unlogged change detectable (`approve verify`), and a snapshot makes a mistaken approval cheap
to undo.

### Reasons stay on the machine

**Decision.** A reason given with a decision (`approve plan --reason`, `check --update --reason`,
`a11y --prune --reason`, a `reason` a client sends) never goes on a committed line. It is stored as
one line (control characters and line breaks become spaces, at most 500 characters) in the store's
`reports/decisions.ndjson`, one line per reference (`{ at, ref, log, id, batch, via, reason, pxsig
}`), and only when git says it leaves `reports/decisions.ndjson` out (`git check-ignore` exits 0), or when the store
is in no git repository (git says so, and no `.git` file or `.git` folder with a `HEAD` is above the
store), where nothing can be committed. Otherwise the reason is not kept, the command says so in one
line, and the decision goes through: `pxsig doctor` reports `reports-not-ignored`. Any other answer
from git (an error such as "dubious ownership" or a broken index, or git that does not start) counts
as not ignored: the line and `pxsig doctor` say git could not tell, and why. A rejection's note
(`reports/rejections.json`, `rejections.ndjson`) is held to the same check: otherwise the rejection
opens with `note: null` and the server's answer says the note was not kept. So is the rejection
packet (`reports/rejected/`, [configuration.md](configuration.md#rejections)): none is written, and
the open rejection says why (`packetError`). `approve log` shows a batch's reason from that file,
else the one a line written before 0.7.6 carries; `pxsig snapshot` never gives one. Lines already
committed stay as they are.

**Why.** The approval and accessibility logs are committed and reach everyone who can read the
repository. A reason is a person's words for the people at that decision; the commit and the pull
request already say what changed and when, and the reference ties the line to the reason on the
machine where it was given.

### No log names a person

**Decision.** No approval, accessibility or repair log line, approval plan or integrity entry
carries a `by` or any other name, email, host or home path. `approvals.identity` is no longer read
(0.7.6): a config that still has it loads, and `pxsig doctor` reports it (`approvals-identity`).
Lines committed before 0.7.6 stay as they are (the log is append-only, and git history keeps them
either way); `pxsig doctor` counts them (`log-legacy-personal`).

**Why.** Who made a decision is the commit's author and the pull request's reviewer, which the
code host already records and checks; `pxsig approve log --trace` points at both. A name pxsig
writes is self-asserted, adds nothing the code host does not say better, and is personal data in
every clone.

## Encryption is reserved, not built

**Decision.** The `.psig` header carries `encryption: "none"`, and readers refuse anything else.

**Why.** Some teams may want baselines of unreleased UI unreadable without a key. Reserving the
field now means adding it later is not a format break. Nothing about it is implemented.

## Research tools live in the repository, not the package

**Decision.** The scripts that measure pxsig on a project (simulated regressions, gate and detail
calibration, benchmarks) live in [`tools/`](../tools/README.md) in this repository and are not part
of the npm package. They drive the same Rust binary and write JSON into the project's
`<store>/reports/`; the dashboard shows the Scenarios, Calibration and Performance tabs only when
those reports exist.

**Why.** They are for people tuning pxsig, not for every install, and their interface may still
change. The gate defaults they produced ship as the built-in config.

## One writer per store

**Decision.** The pxsig commands of the npm CLI that write baselines, logs or the manifest take
`<store>/reports/.lock`: `pxsig check` (the full check, `--update` included), `migrate --apply`,
`doctor --repair --apply` and `pxsig_doctor`'s repair apply, `a11y --prune`, `approve undo`,
`approve verify --adopt`, `approve repair-records --yes` and `pxsig manifest`. The server holds it
for every project it serves, and a full check against a served project goes through the server's
queue. The engine binary takes no lock (`capture`, `baseline`, `pack`, `attach` and `rerecord` write
baselines); the server and the npm commands that call them hold it. Some writers in `reports/` do
not take it: `pxsig report` (its static site, and a gate report in `reports/gate-report/<id>/`, also
`pxsig_gate_report`), `approve plan` (`reports/approval-plan.json`), `approve apply` (it marks
`reports/approval-plan.json` applied; the server writes the approvals, under its lock), `approve
repair-records` without `--yes` (`reports/record-repair-plan.json`), `pxsig doctor` / `pxsig_doctor`
without `--apply` (the ledger), `pxsig react` / `pxsig_react` with `run: true` (`reports/.run/` and
`reports/react.json`), the tools that trace edited files to entries (`pxsig_affected`, `pxsig_check`
with `changed_files` or `since`, `pxsig_stale`, `pxsig_status`, `pxsig a11y --prune` and
`pxsig_a11y` with `prune_plan`, and the CLI commands that run them: `reports/.run/`), and a full
check before it takes the lock (`reports/.run/`). None of them changes a baseline, a log or the
manifest. `pxsig react`, the tracing tools and the full check read the lock and, while another live
process holds it, write `.run/` (and `react.json`) to a temporary folder instead (`pxsig react` then
saves nothing); they take no lock for it, so those writes are not guarded by it: a holder that takes
the lock just after one looked can write the same files. The site, the gate reports and the approval
plan are files no locked writer writes; the record-repair plan, the ledger, `.run/` and `react.json`
are also rewritten by locked writers (the record-repair plan by `approve repair-records --yes`; the
ledger by a check, a repair and the server; `.run/` by a check, a repair and the server;
`react.json` by a check with `--since` or `--changed` and the server), each time whole (a temporary
file, then a rename), so the last one written stands and is read whole.

**Why.** Two writers (a full check and a dashboard approval, two checks in two terminals) would
interleave renders and reports, and an approval could land on a render another process was
rewriting. A lock whose holder proves it is alive by keeping a file named by
the lock's random token open is enough on one machine, needs no daemon, no other program and no
network port, and stops counting as held when its process ends, however it ends: the file stays
behind, and the next command that wants the lock finds it stale and takes it over. A pid alone is not proof:
Windows gives a freed pid to another process within seconds, and has no start time to tell them
apart without starting PowerShell.

## A story's gate beats run-wide settings

**Decision.** Gate values resolve as defaults < project config < `PXSIG_*` environment < CLI flags
< the story's `parameters.pxsig.gate`.

**Why.** A story gate is a judgement written next to the one story it is about; a variable or a flag
is a blunt instrument for a whole run. Letting the run-wide value win would silently loosen (or
tighten) every story someone had tuned.

## Names in entry ids are checked: a warning first, then an error

**Decision.** A state name, or the name of a mode in an entry id (any mode an entry renders in but
the default mode, and in a width suite the default mode too), that is not lower-case letters,
digits and hyphens, and a state's `action` that pxsig does not perform, were a warning in 0.7.8
(`pxsig manifest`, and `name-invalid` in `pxsig doctor`) and are an error from 0.8.0: `pxsig
manifest` stops, naming each, and writes nothing, a story registered on its own is left out with
why, and `name-invalid` is an error that `integrity.severity` cannot lower. A state or mode name
with `/`, `\` or a control character is refused that way too, and a committed manifest whose entry
id holds one is refused by every command that reads it: that id is not a file name, which every
path pxsig builds from it needs ([spec.md](spec.md#entry-id)).

**Why.** Such a name makes entry ids that the tools which check ids refuse, and an unknown action
captures the state with no interaction, so the baseline is not what the story asked for. Refusing
at once would stop projects that have these names today; a release of warnings first lets them
rename, and renaming changes entry ids, which a person then approves.
