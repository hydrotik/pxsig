# pxsig's GitHub settings

The main settings of [hydrotik/pxsig](https://github.com/hydrotik/pxsig), as OpenTofu files. A change
to them is a pull request here, then `tofu apply` by a repository admin; the settings pages are
for looking, not for changing.

| File                   | Settings                                                                                                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `repository.tf`        | Features (issues, projects, wiki, discussions), merge buttons and commit messages, secret scanning and push protection, Dependabot alerts                                                                                             |
| `rulesets.tf`          | **Main** (no deletion or force push on the default branch; the required checks) and **Release tags** (only an admin creates, moves or deletes a `v*` tag)                                                                             |
| `required-checks.json` | The checks Main requires                                                                                                                                                                                                              |
| `environments.tf`      | **npm**: release.yml's publish job waits for the owner's approval, and runs only from `main` or a `v*` tag. **release**: image.yml's build and manifest and release.yml's attest run only from `main` or a `v*` tag, with no reviewer |

Not here: secrets (no file holds a secret's value), Actions variables and permissions. Branch protection rules are not used (the
rulesets replace them).

## Plan

Plan needs admin read on the repository: a fine-grained token with Administration: read, or the `gh`
token of a repository admin. With less, Dependabot alerts and secret scanning cannot be read and
the plan shows changes that are not there.

```sh
brew install opentofu
cd infra/github
tofu init
GITHUB_TOKEN=$(gh auth token) tofu plan
```

The state is local and not committed (`.gitignore`): the `import` blocks rebuild it from GitHub on
the first plan, so a fresh checkout plans with no state at all. A plan that shows changes you did
not make means someone changed the settings in GitHub: put them back with `apply`, or change the
files to match.

## Apply

A repository admin applies, with a fine-grained token of their own (repository: hydrotik/pxsig;
permission: Administration, read and write; GitHub adds Metadata, read). CI
never holds a token that can change the settings.

```sh
GITHUB_TOKEN=<the admin token> tofu apply
```

Read the plan it prints before answering `yes`.

## Required checks

`required-checks.json` is `REQUIRED` in `scripts/required-checks.mjs`: ci.yml's jobs (all but the
engine build) plus `Dashboard screens` (screens.yml), the same checks a release tag needs;
`scripts/check-github-settings.test.mjs` fails when they differ. After renaming or adding a CI job, change `required-checks.json`, then apply.

The **github settings** workflow (`.github/workflows/github-settings.yml`) reads the Main ruleset
every Monday, on `main` when these files change, and when run by hand, and fails when the checks it
requires differ from `required-checks.json`
(`node scripts/check-github-settings.mjs <ruleset.json>`).
