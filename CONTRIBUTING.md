# Contributing

Thank you for helping. This file covers setting up, testing and what a pull request needs.

## Setup

You need:

- Node.js 22.18 or later to work on the repository (`pnpm ui:check` and `pnpm ui:docs` read TypeScript
  with Node's type stripping). `.nvmrc` names it, so `nvm use` (or fnm, or Volta) picks it up; CI
  runs the latest 22.x. The published `pxsig` package needs Node.js 22 or later.
- pnpm 10 (the version is pinned in `package.json`; `corepack enable` picks it up). TypeScript 7 is a
  native compiler: `pnpm install` fetches the package for your platform.
- Rust 1.99.0, with cargo: `rust-toolchain.toml` pins it and rustup installs it, and
  `rust-version` in `Cargo.toml` declares it. A Rust that is not managed by rustup (Homebrew's, for
  one) ignores the pin; put the rustup toolchain first on `PATH`.

```bash
git clone https://github.com/hydrotik/pxsig
cd pxsig
pnpm install
pnpm --dir packages/pxsig/test/react-compiler install --frozen-lockfile --ignore-scripts
cargo build --release          # target/release/pxsig, which the CLI finds in a source checkout
pnpm --filter pxsig exec playwright install chromium
```

The second line installs the React Compiler test fixtures (under Babel 7 and 8): a workspace of its
own, which the first `pnpm install` does not reach, and never a dependency of pxsig. Without it the
React analysis tests skip, naming that command; CI runs the same step.

The last line downloads Playwright's Chromium. The tests that render (the render environment, the
server flows, the capture helpers) need it and the engine binary from `cargo build --release`;
without either, those tests are skipped, with the reason (`no Chromium`, `Rust binary not built`)
in the output. A skip is not a pass, so CI installs both before the suite. On Linux, add `--with-deps` the first time, for the system libraries Chromium
needs.

`node scripts/bootstrap.mjs` (or `pnpm bootstrap`) checks each of these against the pins and runs
the steps that are missing: `pnpm install --frozen-lockfile`, the React Compiler fixtures' install
above, `rustup toolchain install`, `cargo build --release --locked` and the Chromium install. It
never installs Node or pnpm, and it starts no shell. `--check` changes nothing and exits 1 naming what is missing.

Run the CLI from the clone:

```bash
node packages/pxsig/bin/pxsig.mjs --help
```

To try a change against a real project, link the package into that project
(`pnpm add -D link:<path-to-clone>/packages/pxsig`) and set `PXSIG_BIN` to the clone's
`target/release/pxsig`.

## Tests

```bash
pnpm test                                             # all of the below, in this order
cargo test --workspace --all-features --locked        # the engine and the binary, with every feature
cargo test -p pxsig-cli --locked --test react_compile # react-compile in an engine built without it
pnpm -r test                                          # every package (node --test)
node --test scripts/*.test.mjs scripts/*/*.test.mjs   # the repository's own scripts (release, changelog, clean, bench)
```

One suite at a time:

```bash
pnpm --filter pxsig test                   # the CLI, the server, the MCP server, the help pages
pnpm --filter @pxsig/storybook-addon test  # the addon
pnpm --filter @pxsig/dashboard test        # the dashboard's flows against a mocked server
node --test packages/pxsig/test/help.test.mjs   # one file
node scripts/examples-test.mjs             # the examples, end to end (CI's Examples job)
node scripts/examples-test.mjs --fresh     # the same, installed unpinned instead of from their lockfiles
node scripts/dashboard-drift.mjs --base-ref origin/main  # dashboard screens this branch changes (CI, on pull requests)
node scripts/check-clean.mjs               # what must never be committed (below)
node scripts/check-links.mjs               # every relative link and #anchor in the Markdown resolves
node scripts/bench/run.mjs                 # the scale benchmark (docs/benchmark.md); CI runs it nightly
```

The Node tests build their fixtures (stories, manifests, PNGs) in temporary folders. Add tests the
same way: synthesise what you need in code. They find the engine at `target/release/pxsig`, or at
`PXSIG_BIN` when it is set.

### Test layers

Test a behaviour at the lowest layer that can observe it. A function's result is tested by calling
the function, in process; a CLI's exit code and output by running the CLI; focus, layout and pixels
in a browser. When a behaviour can only be reached from the top, the logic usually belongs in a
module of its own (pure functions, injected I/O) that a test can call directly: move it there
rather than adding another end-to-end test.

CI records the layer each test file ran at: in process, starting a process, or starting a browser
(through a CLI it runs, too). A file may not run above the layer `scripts/test-layers-baseline.json`
records for it; a new file that must start a process or a browser says why in a line of its own:

```js
// test-layer: browser — focus order exists only in a rendered page
```

To see the census and check it locally:

```bash
D="$PWD/target/test-layers"; rm -rf "$D"
TEST_LAYERS_DIR="$D" NODE_OPTIONS="--import=$PWD/scripts/lib/test-layers-record.mjs" pnpm -r test
node scripts/check-test-layers.mjs "$D"            # the ratchet
node scripts/check-test-layers.mjs "$D" --report   # files per layer, and the slowest
```

After a file moves down a layer, lower the baseline in its own commit:
`node scripts/check-test-layers.mjs <dir> --update` (it never raises or adds an entry).

## Lint and format

```bash
pnpm lint                      # oxlint (.oxlintrc.json): an error fails CI
pnpm lint:ratchet              # a file may not gain a warning (scripts/lint-warnings-baseline.json)
pnpm lint:workspace            # sherif: the workspace's package.json files agree
pnpm format                    # oxfmt (.oxfmtrc.json); pnpm format:check is the CI gate
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
```

oxfmt leaves alone the files a tool reads or compares by their text: the UI contract (`contract.ts`,
`tokens.ts`, parsed and hashed by `pnpm ui:lock`), the generated UI docs and manifest, and
`docs/agents.md`, whose recipes must match what `pxsig setup` writes word for word. After fixing
warnings, lower the baseline in its own commit: `node scripts/check-lint-warnings.mjs --update`. A
warning that is right to keep gets an inline `oxlint-disable-next-line <rule> -- <reason>`, not a
higher baseline.

`pnpm install` sets up the git hooks (husky): the pre-commit hook lints and formats the staged files, and the
commit-msg hook checks the message against `commitlint.config.cjs`: a header
`<type>(<scope>): <subject>` of at most 100 characters, the scope optional, the type one of
`build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `release`, `revert`, `style`
and `test`, and a subject not in sentence, start, Pascal or upper case and without a full stop at
the end. Never skip them with `--no-verify`.

## File size

CI's clean job lists each source or test file (`.js .mjs .cjs .jsx .ts .tsx .rs`, tests, stories and
scripts included) over 5,000 tokens without prose comments, as a warning on the run:
`node scripts/check-file-size.mjs`. Tokens are ceil((bytes − prose comment bytes) / 4): prose
comments are not counted; a JSDoc block's lines from its first type tag on (`@param`, `@returns`,
`@type`, `@typedef`, `@import` or similar; their descriptions included) and tool directives
(`@ts-…`, `eslint-…`, `oxlint-…`, `@__PURE__` and the like) are, since they are types and
instructions, as a `.ts` file's types are syntax. In JS and TS the parser finds the comments; in
Rust, `//`, `///`, `//!` and `/* */` comments are removed. A JS or TS file that does not parse is
measured as bytes / 4, comments included, and its line says so. It runs only in CI and is advisory: a large file never fails the
run. A large file is a question for review: split one by responsibility when that makes it easier
to read, never only to get under the number.

The script's `EXCEPTIONS` list holds the files measured otherwise, each with its reason, who
approved it and the date; the maintainer approves every entry. An entry without a `ceiling`, such
as a generated file (`approved: 'generated'`), is not counted at all. An entry with a `ceiling` is
counted, and reported only past that ceiling; one with a `review` date is reported again once that
date (UTC) has passed.

## What never goes into this repository

This repository holds source, schemas, tests and documentation. `scripts/check-clean.mjs` fails
the build when a tracked file breaks one of these rules, and CI runs it on every pull request and
every push to `main`:

- **No images, fonts or binaries.** No `.png`, `.jpg`, `.woff2`, `.wasm` and the like.
  Two exemptions: product screenshots in [`docs/product-shots/`](docs/product-shots/README.md),
  shot from demo data (the examples, or the mock data in `scripts/lib/showcase-data.mjs`): no
  names, no paths, at most 1.5 MB each (the folder's README lists one exception: two GitHub
  settings screens for [docs/github-setup.md](docs/github-setup.md)); and the baselines of pxsig's
  own dashboard screens (below), whose `.psig` files hold their images.
- **No baselines or run output, except pxsig's own.** No `.psig`, `.pxsig.json`, stores
  (`.pxsig/`, `__pxsig__/`), renders, diffs, reports, `target/` or `dist/`: those belong to the
  projects under test. Two stores are committed, the dashboard's own screens:
  `packages/dashboard/.pxsig/` (the reference build) and `packages/dashboard/plain/.pxsig/` (the
  plain adapter), each with only `baselines/**/*.psig`, `approvals.ndjson` and `manifest.json`
  ([releasing.md, "pxsig's own baselines"](docs/releasing.md#pxsigs-own-baselines)). `.gitignore`
  and the clean-repo check allow exactly those files.
- **No absolute home-directory paths.**
- **No names from other repositories or organisations.** The script also checks a denylist of
  names. The list is never committed or uploaded anywhere, because that would publish the names:
  it lives on the maintainer's machine, in `~/.config/pxsig/clean-terms` or a git-ignored
  `.clean-terms` at the root of the main checkout (one name per line, `#` for comments); worktrees
  find either. CI does not check names.

Names only come in from reading another repository, so the name check runs after that work, not on
every push. Read other repositories through the `peer-reader` agent (`.claude/agents/`), which
reports in neutral terms, and before pushing that branch or opening its pull request run `/scrub`
(`.claude/commands/`), or by hand:

```bash
node scripts/check-clean.mjs --require-terms --since origin/main --text pr-body.md
```

`--since` adds the branch's commit messages and `--text` a draft such as the PR body. A hit prints
where it is, never the name.

Run `node scripts/check-clean.mjs` by hand any time. With `--all` it checks every file on disk,
not only tracked ones.

In examples and docs use neutral names: `packages/ui`, `apps/storybook`, `my-design-system`.

## The dashboard

The dashboard is built from `packages/dashboard` into `packages/pxsig/dist/dashboard`, which is not
committed, on the hydrotik design system (below; see
[packages/dashboard/README.md](packages/dashboard/README.md)). Changes to the server, the data it
serves (`packages/pxsig/src/report.mjs`) and the API are testable without a build.

### The design system

pxsig has one UI, the hydrotik design system's, and every build of the dashboard in this
repository uses it: each worktree, each local build and each CI job. It comes from a pinned commit
committed in the repository, `design-system.json` (`{ "commit": "<40 lower-case hex>" }`), fetched
into the worktree's git-ignored `target/design-system`. Set where it comes from once per clone (a
git URL or a local checkout of the design-system monorepo; the clone's own git config, shared by
every worktree, never committed):

```bash
git config pxsig.dsSource <git URL or local checkout>
pnpm ds:fetch           # fetch the pinned commit and install it (the build does this when needed)
pnpm build:dashboard    # hydrotik, at the pinned commit
```

`PXSIG_DS_SOURCE` overrides the setting for one command: a folder is built from as it is, anything
else (a git URL) is fetched from. A folder must have its dependencies installed (`pnpm install` in
it): the build checks that first, and when they are missing it stops with one line that says so,
rather than Vite's error for every import the design system makes. Without either, the build fails
and names the fix; it never builds plain by default. Name another adapter only where it is the subject:
`PXSIG_UI_ADAPTER=plain pnpm build:dashboard` (or a path, as for the custom-UI example). Keep the
checkout inside the worktree: the Vite build fails on a design system under a system temp folder
on a Mac. `PXSIG_DS_DIR` moves it (the fetch and the build both read it); CI sets it to the
runner's temp folder, so no cache saves it. The source is never left on disk: the fetch removes
`.git/FETCH_HEAD` and the reflogs, and the checkout has no remote.

`pnpm ds:fetch` also says how far the pin is behind the design system's default branch, and whether
the design-system files the reference adapter imports changed since (a warning past 20 commits or 14
days; scripts/lib/ds-behind.mjs). It never fails. For a local checkout as the source, the default
branch is that checkout's `origin/HEAD`, or its own `HEAD` when it has none; the line says which.

**Bumping the pin** is a reviewed commit: set `commit` in `design-system.json` to the design
system's new commit (its full SHA), run `pnpm ds:fetch` and `pnpm build:dashboard`, then
`pnpm screens:check` for the dashboard's own baselines, and refresh the reference adapter's
declarations: build the design system (`pnpm turbo run build --filter=@hydrotik/design-system` in
`target/design-system`), then `pnpm ui:types` (below). CI
(`screens.yml`, `release.yml`) builds the commit the file names, fetched with the `PXSIG_DS_SOURCE`
secret.

`pnpm screens:check` runs pxsig's container as `linux/amd64`, the architecture CI renders on, on
every machine. On Apple silicon Docker emulates it (Docker Desktop: Settings, General, "Use Rosetta
for x86_64/amd64 emulation on Apple Silicon"), which is slower but renders what CI renders; the
native arm64 variant does not. The engine it runs on (`PXSIG_LIVE_BIN`) must be an x86-64 Linux
build, and an arm64 copy of the image pulled before stops the run with the command that removes it
([docs/releasing.md](docs/releasing.md#pxsigs-own-baselines)).

A screen that passes but whose baseline was made in another render environment (a new image, new
launch arguments) is re-taken by a person at a terminal with `PXSIG_LIVE_BIN=… pnpm screens:check
--update --kind environment` (`--project plain` for the plain store), never with `pxsig check
--update`, which refuses this project. It writes only the entries that pass with a baseline from
another environment, logs each as an environment re-take, and writes nothing when anything in the
run failed ([docs/releasing.md](docs/releasing.md#pxsigs-own-baselines), "A new render
environment").

Views import components only from `@ui`, the UI contract (`packages/dashboard/src/ui/`). A new
contract component needs its section in `docs/ui/build-adapter.md`, an entry in the reference
adapter's `conformance.json` and a feature in `src/ui/features.ts` that renders it; a new feature
needs its entry in `features.ts`. The plain adapter (`src/ui/adapters/plain/`) and the example's
copy (`examples/custom-ui/pxsig-ui/`) stay identical but for their contract import;
`test/build-config.test.mjs` checks it. The plain adapter has baselines of its own
(`packages/dashboard/plain/`, the `Dashboard screens (plain)` job, which fails on a screen to
review as the reference job does; docs/releasing.md, "pxsig's own baselines"): a change to `adapters/plain/`, to its
example copy, or to the dashboard as a whole is reviewed in that store too, and one confined to `adapters/hydrotik/` or a pin bump moves only the
reference store.

Any change to the contract (a component, a prop, a token, an icon) also bumps `CONTRACT_VERSION`
in `contract.ts`, minor or major ([docs/ui/contract-changes.md](docs/ui/contract-changes.md) says
which), adds that version's section to `contract-changes.md`, keeps the reference adapter's
`conformance.json` `contract` at the new version, and records it with `node scripts/ui.mjs lock`.
`pnpm ui:check` fails until all four agree. Then:

```bash
pnpm ui:docs     # regenerate src/ui/manifest.json and docs/ui/features.md
pnpm ui:check    # what CI runs: no design-system import outside the adapters; code and docs agree
pnpm ui:gaps     # an adapter's conformance: --ui <name or path>, else PXSIG_UI_ADAPTER, else hydrotik when PXSIG_DS_SOURCE is set, else plain
pnpm typecheck   # tsc over the dashboard, every adapter and the Node projects (pxsig, the addon, scripts, tools); with a design-system source, the reference adapter against the pinned checkout too
```

The reference adapter is type-checked (and linted) in CI against
`adapters/hydrotik/design-system.d.ts`: the design system's own declarations for the names the
adapter imports, generated from a built checkout. After the adapter imports a new name, or the
design system changes, regenerate it with `pnpm ui:types` (`ui.mjs lock` does too when a source is
configured): it reads the pinned checkout `pnpm ds:fetch` makes, built, never the source itself, so
a local checkout of the design system at another commit cannot write another commit's API. With a design-system source configured (`pxsig.dsSource` or
`PXSIG_DS_SOURCE`), `pnpm typecheck` checks the adapter and the declarations against the pinned
checkout `pnpm ds:fetch` makes (fetching it when needed), never the source's own head, and fails while
the declarations are stale; build that checkout first, as for bumping the pin.

## Changelog fragments

A pull request that changes something a user can notice adds a fragment under `changelog.d/`
([changelog.d/README.md](changelog.d/README.md)) instead of editing `CHANGELOG.md`, which changes
only in a release. `node scripts/changelog.mjs check --since origin/main` fails a branch that
changes shipped code (`packages/*/src`, the addon's `.mjs`/`.cjs` files, `crates/*/src`) and adds
no fragment. A refactor or a test-only change that users cannot notice says so instead: put a line
`Changelog: none` in the body of one of the branch's commits.

## CI job names

The jobs in `.github/workflows/ci.yml` are required checks, matched by their exact names (with
their matrix legs: fourteen in all). Renaming, adding or removing a job, or changing its `name:`,
leaves a required check waiting forever and blocks every pull request. New checks go in as steps
inside an existing job. The Main ruleset also requires `Dashboard screens` (`screens.yml`), so the
same holds for that job's name. The ruleset is applied from
[infra/github](infra/github/README.md): a job renamed or added changes
`infra/github/required-checks.json` in the same pull request, and a repository admin applies it. Every third-party action is pinned by its full commit SHA, with a
`# vX.Y.Z` comment naming its release; `dtolnay/rust-toolchain` has a comment naming the branch
and the date it was pinned instead.

## Dependencies

Dependabot (`.github/dependabot.yml`) opens update pull requests every Monday for the GitHub
Actions, the pnpm workspace (grouped as `dev` and `prod`), the examples' own lockfiles
(`examples/single-package`, `examples/monorepo`, `examples/custom-ui`, grouped as `examples-dev` and
`examples-prod`) and the Rust workspace. They go through
the same checks as any other pull request.

CI checks the dependencies against public advisory databases: `cargo deny --locked check`
(`deny.toml`: advisories, licences, sources) in the Rust job on Linux, and
`pnpm audit --prod --audit-level high` (only what ships to users) in the clean job. Both read the
database over the network, so a new advisory can fail a pull request that did not touch a
dependency. That is intended. The nightly benchmark workflow (`.github/workflows/bench.yml`) runs
`pnpm audit --prod --audit-level high` and `cargo deny --locked check advisories` too, so an
advisory published between pushes fails a nightly run. The fix is one of:

- **an update** of the affected dependency, in its own commit; or
- **an ignore entry with a reason and a date**: in `deny.toml` (`[advisories] ignore`, whose
  entries take a `reason`) for a crate, or in `pnpm.auditConfig.ignoreGhsas` in the root
  `package.json` for an npm package (JSON has no comments: the reason and the date go in the commit
  that adds it). The reason says why the advisory does not apply or what the fix is waiting on; the
  date says when to look again.

The root `package.json` carries `pnpm.overrides` and `pnpm.patchedDependencies` (JSON has no
comments, so the reasons are here):

- `vite` and `vite-node`: `@vanilla-extract/compiler` depends on its own `vite` and `vite-node`
  (`^5 … ^8`, `^3.2.2 … ^6`); the overrides resolve both to the dashboard's Vite 8 line, so the
  dashboard builds with one Vite. Dependabot skips Vite majors for the same reason
  (`.github/dependabot.yml`): a new Vite major is taken by hand, overrides included.
- `ws@<8.23.0`: a `ws` below 8.23.0 (GHSA-37g9-w4hg-h9qr) resolves to `^8.23.1`. It reaches the
  production tree through the addon's `storybook`; the override stops mattering once `storybook`
  resolves a patched `ws` by itself.
- `picomatch@4.0.7`: patched by `patches/picomatch@4.0.7.patch` against a single-branch extglob
  ReDoS (GHSA-fc5q-39xc-vjpf) that has no fixed release; [patches/README.md](patches/README.md)
  says why and when to remove it. The examples declare the same patch in their own
  `package.json`.

Advisories for development tooling arrive as Dependabot pull requests instead of failing CI. A
licence outside `deny.toml`'s `allow` list fails; adding one is a decision for the owner.

## Pull requests

- One change per pull request, with a description of what changed and why.
- Tests for new behaviour and for bug fixes.
- `pnpm test`, `pnpm lint`, `pnpm lint:ratchet`, `node scripts/check-clean.mjs` and
  `node scripts/changelog.mjs check --since origin/main` pass.
- Update the docs in `docs/` when a command, flag, config key, file format or default changes, and
  add a fragment in `changelog.d/` ([changelog.d/README.md](changelog.d/README.md)); `CHANGELOG.md`
  itself changes only in a release. A change to shipped code with no fragment fails CI unless a
  commit message body has the line `Changelog: none` (a refactor or a test, nothing a user notices).
- **Formats are contracts.** Spec v1 records, the `.psig` container, integrity status codes and
  exit codes change only with a version bump and a migration path. Status codes are only ever
  added, never renamed.
- **Safety rules are not negotiable.** Integrity repairs never write signatures and never approve.
  Writing baselines in bulk needs a person at a terminal. Agents cannot approve: no MCP tool
  approves, and bulk approval refuses under an assistant's marker. A change that weakens one of these will not be merged.

## Reporting issues

Use GitHub issues for bugs and ideas: the forms are Bug, The gate got it wrong, Feature and
Documentation. For a gate that flagged nothing, or missed a change, `pxsig report <id>` (or Report
to pxsig in the dashboard's inspector) prepares the report: see [docs/gate-issues.md](docs/gate-issues.md).
Issues are public: leave out paths, names and anything from a private project. For security
problems, see [SECURITY.md](SECURITY.md).
