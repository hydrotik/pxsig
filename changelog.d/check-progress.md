### Behaviour changes

- **`pxsig check --full` shows its steps as it runs.** The full check (also `--update`,
  `--suite`, `--modes`) used to print nothing while it rendered, for minutes on a large project. It
  now prints each step on stderr: Storybook, the browser (`Browser ready · chromium <version>`),
  rendering with a bar, the count and the entry it is on, writing baselines under `--update`, the
  comparison with baselines, each retry, and the report. On a terminal each step is one line with
  a spinner, then `✓` or `✗` and its time (`m:ss` from a minute); in CI, a pipe or under a coding
  assistant (`plain`), one line at a step's start and one with its time at its end (`: failed`
  when it failed), with no colour codes or redraws; with `--json`, nothing. Progress output does
  not change the `[check]` lines on stdout, the reports or the exit codes
  ([cli.md](../docs/cli.md#pxsig-check---full)).
  To update: nothing to do; a log that reads the check's stderr sees the new step lines.
