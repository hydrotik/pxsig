# Product shots

Screenshots of pxsig for the README and the docs. This is the only folder where images may be
committed (`scripts/check-clean.mjs` allows png, jpg, webp, avif and gif here and nowhere else).

## What belongs here

- Screenshots of pxsig itself: the dashboard, the Storybook addon, the CLI.
- Shot from demo data: the projects in `examples/`, or the mock data `scripts/showcase-shots.mjs`
  serves (the two shots below), never a real design system or app. No names
  from other repositories, no home paths, no host names in the frame.
- Compressed losslessly, at most 1.5 MB each (the README loads them; check-clean fails a larger
  one). Aim for under 1 MB.
- Never baselines, renders, diffs, stores or fonts: those belong to the project under test.
- Two screenshots that are not of pxsig: the GitHub settings screens that
  [github-setup.md](../github-setup.md) walks through, taken by hand on pxsig's own repository and
  cropped below the account's header, so no avatar or notifications remain (the repository's tab
  bar stays).

A shot that shows a staged or mocked state, rather than a real run on an example, says so here.

## Re-shooting

```bash
pnpm build:dashboard   # the pinned design system; see packages/dashboard/README.md
node scripts/showcase-shots.mjs
```

`scripts/showcase-shots.mjs` serves the built dashboard with mock data: a design system in the
middle of a review (`scripts/lib/showcase-data.mjs`: 42 entries, changes, new stories, render and
coverage errors, an accessibility violation, stale entries, 14 runs). The card the inspector
compares is rendered by the script, before and after a change. It shoots the light theme at
1560×1000 CSS px and 2x, crops the Overview to its content and the inspector to its dialog,
compresses the PNGs with `oxipng` or `zopflipng` when one is installed, and records the version
in `shots.json`. The data is mocked; the dashboard is the real build. Every minor or major release
re-shoots them on its release branch, and so does a patch when any of the dashboard's screen
baselines changed since the version `shots.json` names ([releasing.md](../releasing.md#product-shots));
`scripts/check-shots.mjs` fails the release otherwise. `--serve` keeps the mock dashboard running for shots
by hand.

`scripts/workflow-shot.mjs` draws the workflow infographic (`scripts/lib/workflow-graphic.mjs`:
the three lanes; its header names the docs the labels come from) on the pinned design system's
tokens, fonts and icons (`pnpm ds:fetch` first), and shoots it at 2x in both themes. It fails,
leaving the images in place untouched, when a card is off whole pixels, overflows, or a connector
or label crosses a card. It is not a dashboard shot: re-shoot it when the workflow it shows
changes. `showcase-shots.mjs` keeps both images listed in `shots.json`, whose `by` names the script
that makes each.

`scripts/product-shots.mjs` shoots a real run instead: the `examples/single-package` project checked,
changed and checked again (`--approve-manually` waits for a person to approve its first renders
through the dashboard link, so the approval log is real too).

## Files

| File                                      | What it shows                                                                                                                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `overview.png`                            | The README hero: the Overview mid-review — status cards, Open Items, the Errors card (render and coverage errors, the two new entries to approve), Stale Entries by Component, Changed Entries per Run |
| `inspector.png`                           | The review's first change: a project card, baseline and latest render side by side, the changed regions boxed and listed, and the metrics that failed the gate                                         |
| `workflow-light.png`, `workflow-dark.png` | The README's workflow infographic: Local, Pull Request / CI and pxsig's Own Release, light and dark                                                                                                    |
| `github-ruleset-page.png`                 | The **Main** ruleset in the repository settings: the Settings tab, Rulesets in the sidebar, the Ruleset updated banner ([github-setup.md](../github-setup.md))                                         |
| `github-ruleset-status-checks.png`        | The ruleset's Automated verification section: Require status checks to pass, the options under it, the Required status checks box ([github-setup.md](../github-setup.md))                              |
| `shots.json`                              | The version the dashboard shots (by → showcase-shots.mjs) were taken at, and every README image a release needs (scripts/check-shots.mjs reads it)                                                     |
