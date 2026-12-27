# Scale benchmark

For maintainers. A nightly check that pxsig's read paths stay fast at the size of a real design
system: 1,074 entries in the main manifest, 1,668 in a matrix suite (2,742 baselines and renders),
168 story files with 537 stories, about 1,000 code files under `src`, a 3,000-line approval log and
a 442-run history. Each baseline and render is about 90 KB, within the range of real ones (the pxsig
repository's own committed baselines run from 31 to 264 KB, median 136 KB;
`scripts/bench/fixtures.mjs`), so reading and hashing them costs close to what it does in a real
store. The sizes are hydrotik's on 2026-10-25 (`SIZE` in `scripts/bench/generate-store.mjs`). No
browser and no Storybook: render speed is measured on a real project, not here.

```bash
cargo build --release
node scripts/bench/run.mjs                 # generate a store in a temporary folder, time, compare
node scripts/bench/run.mjs --against DIR   # …and time an installed pxsig (DIR = its package folder) in the same run
node scripts/bench/run.mjs --keep          # …and keep the store (and the packed install) to look at
node scripts/bench/run.mjs --checkout      # time packages/pxsig in place instead of a packed build (profiling)
node scripts/bench/generate-store.mjs DIR  # only the store (the same for the same --seed)
```

## What it times

What users install: the commit packed the way a release packs it and installed into an empty
project in a temporary folder (`scripts/bench/pack.mjs`). `scripts/pack-release.mjs`, the release's
own pack, packs copies of the packages; the engine from `cargo build --release` is packed as the
host's platform package (`scripts/make-platform-packages.mjs --only`), where an installed pxsig
looks for its engine, and pxsig's tarball and that one are installed with `npm install`. A
checkout without a built dashboard packs a placeholder like a release dry run's, with an `assets/`
folder for `pxsig report`.

Not the git checkout: run from a clone, pxsig does work an installed copy never does. `doctor`
asks git about the dashboard source (`pxsigSource` in `packages/pxsig/src/lib/build-identity.mjs`,
which returns at once under `node_modules`), about 80 ms on a Mac, enough to put the checkout past
the 30% line against a release while a packed build of the same commit is within a few percent of
it. `--checkout` times `packages/pxsig` in place, with `PXSIG_BIN` honoured as before: use it to
profile the code you are editing without packing, not to compare with a release.

Each step is a fresh `node` process, start-up included, as a person runs it. One warm-up run, then
the median of `--runs` (5).

| Step     | Command                                                                                                                                                                 | Budget |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| affected | `pxsig affected --since HEAD~1` (an edited component, an edited shared module, one re-baselined entry, one log line)                                                    | 2 s    |
| list     | `pxsig list`                                                                                                                                                            | 3 s    |
| doctor   | `pxsig doctor --offline`                                                                                                                                                | 3 s    |
| plan     | `pxsig approve plan --all-changed` (12 changed entries)                                                                                                                 | 3 s    |
| data     | the dashboard's data, as `GET /__pxsig/data` builds and serialises it                                                                                                   | 2 s    |
| ledger   | the integrity ledger as `pxsig serve` computes it, twice in one process: on start, and again, as after each decision and check                                          | none   |
| compare  | the engine's `check` over every entry of each run manifest (the main manifest and the matrix suite, 2,742), without the content cache, environment plan or history line | none   |
| report   | `pxsig report`: the static report, with its data and a copy of every render and baseline image                                                                          | none   |

A step with no budget (`ledger`, `compare`, `report`) is held to the last release, and to
`scripts/bench/baseline.json` once a release records a time for it. `report` copies the dashboard
build too: the placeholder for this commit when no dashboard is built (the nightly run builds
none), the published dashboard for the last release, a few files more. `--checkout` leaves
`report` out when `packages/pxsig` has no built dashboard. A step fails when its median is over its budget, or, with
`--against`, when it is more than 30% slower than the last release's median from the same run
([below](#against-the-last-release)). More than 50% over the time `scripts/bench/baseline.json`
records for the same OS is a warning: the table says `warn`, and on GitHub the run carries an
annotation, but it does not fail. That baseline is one nightly sample from another night, and shared
runners differ by more than 50% from night to night (on 2026-10-28 every step ran about 30% faster
than the nights around it), so a rise under 100 ms is not counted against it either. With no
baseline for the OS, only the budgets and the same-run comparison apply.

## Against the last release

The nightly run installs the last release from npm (`pxsig@latest`, with its own engine from its
platform package) and times it in the same job, on the same store, alternating with a packed build of `main` run by
run: one warm-up each, then `main`, release, `main`, release… Both are installed packages, so the
two do the same work and differ only in their code; before 0.7.7 the benchmark ran `main` from the
checkout, which also paid for its checkout-only git calls. So a slower stretch of the shared
runner slows both, and the comparison is between two medians taken minutes apart, not on different
nights.

The threshold is 30% (`RELEASE_RATIO`), and at least 25 ms (`RELEASE_FLOOR_MS`). Measured on
2026-11-02 (macOS, three full runs of `main` against 0.7.3 with the same engine binary): within one
run the two medians differed by at most 3.6% per step, while the same step moved by up to 11%
between runs (`affected` 314 → 280 ms). 30% leaves room for that spread several times over and
still catches a real slowdown. On the Linux runner, two runs with the release in the
same job, both started by hand on 2026-11-02 (41392549344 on the branch that added the comparison,
41508925861 on `main`), put the code under test at most 1.6% slower than 0.7.3 on any step (`plan`,
513 against 505 ms).

The floor is for a step so fast that 30% of it is a few milliseconds of process start-up: it only
decides under about 83 ms (25 / 0.3). Above that, every step is held to 30%, `list` (about 100 ms on
Linux) included. Earlier the floor was a flat 100 ms, which let any step under about 333 ms rise
by more than 30%: `list` could nearly double (102 → 202 ms) without failing. A step the release
cannot run (a store format it does not read) is reported and not compared.

## In a release

The release does not run the benchmark. Its first job reads the newest completed nightly run on
`main` whose commit is the tagged one or an ancestor of it
(`scripts/bench/release-gate.mjs`), and that run's "Benchmark against the last release" step:

- **success:** the release goes on, and its summary names the run;
- **failure:** the release stops. Fix the slowdown, or re-run bench on `main` (Actions → bench →
  Run workflow) if it was the runner, then re-run the release;
- **the step did not succeed** (cancelled, skipped, or no step of that name in the run): the
  release stops, as for a failure. A test reads `bench.yml` and checks that the step name the
  release looks for is there. If GitHub cannot be asked for the run's steps, the release stops too;
- **no such run:** the release goes on with a warning, so a missing benchmark (a new repository,
  runs past their retention) never blocks a release for good.
- **a run too old to speak for the tag:** more than 7 days old at the release (`MAX_AGE_DAYS`), or
  more than 20 commits on `main` before the tagged one (`MAX_BEHIND`, counted along the first
  parent, so about one per merged PR). It counts as no run, whatever its result: the release goes on
  with a warning that says how to get a fresh one (`gh workflow run bench.yml --ref main`, or
  Actions → bench → Run workflow; then re-run the release). With the nightly schedule a run is
  normally less than a day old; dispatching one on the release commit just before tagging is the
  surest way to have the release gated on it.

The notice names the run, how long ago it ran and how many commits before the tag.

Only that step counts: the same job's advisory checks are `ci.yml`'s, which the tagged commit has
already passed. A dry run skips it.

## Where it runs

`.github/workflows/bench.yml`: nightly at 03:30 UTC on Linux, and by hand (Actions → bench → Run
workflow). Never on pull requests. The table is on the run's summary page; the run uploads
`bench-results` (`bench-results.json`, in `baseline.json`'s shape, with the release's times from
the same run under `release`). The Node CI job runs the tests in `scripts/bench/`
(`scripts/*/*.test.mjs`) on every OS: the generator, the packing, the pass/fail rules and the
release's reading of a run (including that `bench.yml` still has the step it reads), not the
timings.

## Refreshing the baseline

At each release, on the `release/X.Y.Z` branch: download `bench-results` from the latest nightly
run on `main` and commit it as `scripts/bench/baseline.json`. The file keeps the other OSes' times
and replaces Linux's. Its `pxsig`, `measuredAt`, `node` and `release` describe that Linux run.

A macOS time is taken on a Mac with an engine built for the Mac's own architecture (on Apple
silicon `aarch64-apple-darwin`, not an x86_64 build run under Rosetta) and the last release
installed from npm, whose platform package is native: `node scripts/bench/run.mjs --against DIR
--out results.json`. Copy only `times.darwin` from `results.json` into `baseline.json`, and say in
its `note` which commit, date and Node version the darwin times come from. Writing `--out
scripts/bench/baseline.json` directly would relabel the Linux times with the Mac's run and, with
`--against`, replace the Linux release times with the Mac's.

## Render counting

`react.renders` ([configuration.md](configuration.md#react)) works in the browser, so this
benchmark does not time it. Its budget is at most 5 ms per entry and at most 2% of a full check.
Measured on 2026-11-04 with a full check of hydrotik's static Storybook build (1,074 entries, 8
pages, Chromium, macOS), twice with the setting off and twice on, alternating: 106.3 s off and
106.9 s on both times, +0.65 s (0.6%), about 4.8 ms of page time per entry, most of it the wait
after a capture that followed a commit (`settled`, [spec.md](spec.md#render-counts)). The hook's
own walk of a commit is about 0.5 ms for 5,000 components;
`packages/pxsig/test/react-renders.test.mjs` asserts that it stays within 25% of React's own time
for the same commit (the least of seven mounts of a 1,000-row grid). Both pairs gave the same
verdict for every entry, and the renders that differed between off and on differed as much
between two runs with the setting off.

## React analysis

`pxsig react` is measured by hand, not nightly: it needs the React Compiler, which the generated store does not have. The
numbers below are the whole command, Node start-up (about 70 ms) included, the median of three, on
an Apple M4 Max (14 cores), Node 22.22, `babel-plugin-react-compiler` 1.0.0 under `@babel/core`
7.29, `react.lint` on (two compiler passes per file side), 4 worker threads. The fixture: 10
component files of 8 components each (80 functions), every one changed since `main`.

| Case                         | Budget (design) | Measured | Notes                                                                                               |
| ---------------------------- | --------------- | -------- | --------------------------------------------------------------------------------------------------- |
| Nothing to analyse           | no worker       | 0.31 s   | No worker thread is started (a test checks it), so Babel, which only a worker loads, is not loaded. |
| 10 changed files, cold cache | 1.5 s           | 1.41 s   | 20 file sides compiled.                                                                             |
| 10 changed files, warm cache | -               | 0.58 s   | Every side from `<store>/cache/react`: the plan, the hashes and the compare.                        |
