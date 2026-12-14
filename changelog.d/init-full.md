### Behaviour changes

- **`pxsig init` asks the setup questions (Enter keeps each default).** A person at a terminal is
  asked about the project, Storybook, theme modes, checks, breakpoint widths and how width groups
  are reviewed, approvals and gates, one question at a time with the default in brackets. Without a
  person (CI, piped output, an assistant, `--json`) nothing is asked and every default is taken; a
  new config now also records the stories folder found in a `storybook-static/` build and the
  breakpoint widths suggested from the project's `@media` and `@container` queries and
  breakpoint tokens ([cli.md](../docs/cli.md#pxsig-init-dir)).
  To update: nothing to do; `--yes` keeps every default, and `--set capture.widths=none` writes no
  widths.
- **On an existing config, init proposes the missing keys and writes them after `yes`.** Before, it
  never edited an existing config. Now it asks only what the config does not answer, shows the
  settings, and writes them after a typed `yes` or with `--write`; without either the config is not
  changed and the settings are listed.
  To update: nothing to do; answer anything else to keep the file as it is.

### Added

- **`pxsig init` for agents: `--plan`, `--answers`, `--set`, `--write`.** `pxsig init --plan
  --json` prints the questions, defaults, detected values and which answers only a person may
  give, and writes nothing. `--answers <file.json>` and `--set key=value` answer them. An agent's
  answer may only fill a key the config does not have and is never a person-only one: such an
  answer is refused, with the command the person runs instead.
