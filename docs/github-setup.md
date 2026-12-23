# Required checks on GitHub

A walkthrough for making checks required on a protected branch with a GitHub ruleset, one click
per step, and the `gh` commands that confirm the result. It is written for a person in the GitHub
web interface and for an assistant guiding that person or checking the outcome.
[required-checks.md](required-checks.md#branch-protection) covers what to require and why.

The labels below are GitHub's own words, as the repository settings showed them on 2026-12-10, except where a step says otherwise.
GitHub changes its interface from time to time; a label that differs is a sign to look nearby,
not to stop.

## Which names to require

A required check is matched by its exact name, as GitHub shows it on a pull request.

**A project that uses pxsig** requires the job that runs `pxsig check`: in the example in
[required-checks.md](required-checks.md#github-actions-example), the job is named `pxsig`.

```text
pxsig
```

**pxsig's own repository** requires the 14 names in `scripts/required-checks.mjs` (`CI_CHECKS`):
the jobs of `.github/workflows/ci.yml`, each matrix leg by its own name.

```text
Clean repository
Rust (ubuntu-latest)
Rust (macos-latest)
Rust (windows-latest)
Node (ubuntu-latest)
Node (macos-latest)
Node (windows-latest)
Dashboard (ubuntu-latest)
Dashboard (macos-latest)
Dashboard (windows-latest)
Examples (end to end) (ubuntu-latest)
Examples (end to end) (macos-latest)
Examples (end to end) (windows-latest)
Older pxsig on this store
```

pxsig's **Main** ruleset also requires `Dashboard screens` (from `.github/workflows/screens.yml`):
15 names in all. pxsig's own settings are applied from OpenTofu files, not these steps:
[infra/github](../infra/github/README.md).

GitHub suggests the names of checks that have already run on the repository. Run CI once (open a
pull request) before adding a new job's name.

## Steps

1. Open the repository and click the **Settings** tab (top bar, right end).
2. In the left sidebar, under the group "Code, planning, and automation", click **Rulesets**, then
   **Rulesets** under it.
3. Click the ruleset's name. pxsig's own is **Main**; its target reads "Applies to 1 target:
   `main`". With no ruleset yet, look for a button to create one (likely **New ruleset**, then
   **New branch ruleset**; these two labels are not confirmed by a screenshot).
4. In the section **Automated verification**, tick **Require status checks to pass**.
5. Open the additional settings with the button under it (its closed label is not confirmed by a
   screenshot; likely **Show additional settings**). Once open, the button reads **Hide additional
   settings**.
6. Set the two options that appear (see [Nearby options](#nearby-options)).
7. In the **Required status checks** box, click **+ Add checks**.
8. Type a check's name exactly as listed above, and pick it from the list. The added check shows
   the source "GitHub Actions".
9. Repeat steps 7 and 8 for each name.
10. Click the save button at the bottom of the page.
11. Confirm the green **Ruleset updated** banner at the top of the page.

Leaving the page without saving keeps the old list: the checks added on the page are lost.
This happened on 2026-12-10. Check the result with the commands below.

![The ruleset page in the repository settings. The Settings tab is outlined in the top bar; in the left sidebar, under "Code, planning, and automation", Rulesets and the Rulesets item under it are outlined. The page reads "Rulesets / Main", Active, with a green "Ruleset updated" banner, the ruleset name Main, and "Applies to 1 target: main".](product-shots/github-ruleset-page.png)

![The Automated verification section. "Require status checks to pass" is ticked and outlined with the "Hide additional settings" button under it. Below are the unticked options "Require branches to be up to date before merging" and "Do not require status checks on creation", then the Required status checks box with "+ Add checks" outlined, listing Clean repository, Older pxsig on this store, Node (ubuntu-latest), Node (windows-latest), Examples (end to end) (ubuntu-latest) and Examples (end to end) (windows-latest), each with the source GitHub Actions.](product-shots/github-ruleset-status-checks.png)

## Nearby options

| Option                                               | Recommendation                                                                                                                                                                                                                                   |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Require branches to be up to date before merging** | On, or use the merge queue instead ([required-checks.md](required-checks.md#merge-queue)). GitHub's note under it: it does not take effect unless at least one status check is enabled. pxsig's own **Main** ruleset leaves it off.              |
| **Do not require status checks on creation**         | required-checks.md makes no recommendation. GitHub's note: "Allow repositories and branches to be created if a check would otherwise prohibit it." pxsig's own **Main** ruleset leaves it unticked, so creating `main` needs the checks to pass. |

The rest of the protected branch's settings (a pull request before merging, Code Owners review,
no bypass) are in [required-checks.md](required-checks.md#branch-protection) and
[codeowners.md](codeowners.md).

## Check it worked

These commands read the saved ruleset, so they also catch a change that was never saved. They need
the GitHub CLI (`gh`), signed in (`gh auth login`). Replace
`<owner>/<repo>` with the repository.

List the rulesets, with their ids:

```bash
gh api repos/<owner>/<repo>/rulesets --jq '.[] | [.id, .name, .target, .enforcement] | @tsv'
```

For pxsig's repository this prints the **Main** ruleset as a `branch` ruleset, `active`. Then list
that ruleset's required checks:

```bash
gh api repos/<owner>/<repo>/rulesets/<id> \
  --jq '.rules[] | select(.type=="required_status_checks") | .parameters.required_status_checks[].context'
```

Expected: one line per required check. A project that uses pxsig prints its job's name (`pxsig`).
pxsig's repository prints every name in the list above, in any order, plus any
extra such as `Dashboard screens`.

Or ask what applies to the branch, from every ruleset that targets it:

```bash
gh api repos/<owner>/<repo>/rules/branches/main \
  --jq '.[] | select(.type=="required_status_checks") | .parameters.required_status_checks[].context'
```

The two options above are in the same rule's `parameters`: `strict_required_status_checks_policy`
is **Require branches to be up to date before merging**, and `do_not_enforce_on_create` is **Do
not require status checks on creation**.

```bash
gh api repos/<owner>/<repo>/rulesets/<id> \
  --jq '.rules[] | select(.type=="required_status_checks") | .parameters | del(.required_status_checks)'
```

## If it did not work

- **Not saved.** The commands above print the old list. Repeat the steps and save at the bottom of
  the page; wait for **Ruleset updated**.
- **A name that differs from the job's.** A matrix job reports one check per leg, for example
  `Node (ubuntu-latest)`, not `Node`. A required name that no job reports leaves every pull request
  waiting: GitHub lists the check as expected, waiting for a status (this wording is not
  confirmed by a screenshot). Compare with the names on a pull
  request's checks list.
- **The check has not run yet.** **+ Add checks** suggests names from runs on the repository. Open
  a pull request so CI runs the job, then add it.
- **A workflow skipped by a `paths:` filter.** It reports nothing, so the required check waits.
  See [required-checks.md](required-checks.md#always-run-select-inside-the-job).
