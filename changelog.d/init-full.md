### Behaviour changes

- **`pxsig init` asks the setup questions (Enter keeps each default).** A person at a terminal is
  asked about the project, Storybook, theme modes, checks, breakpoint widths and how width groups
  are reviewed, approvals and gates, one question at a time with the default in brackets. Without a
  person (CI, piped output, an assistant, `--json`) nothing is asked and every default is taken,
  except the breakpoint widths: those are a person's choice, so init lists the widths it found
  (`undecided` in `--json`) with the commands that set them, and writes none. A new config also
  records the stories folder found in a `storybook-static/` build
  ([cli.md](../docs/cli.md#pxsig-init-dir)).
  To update: nothing to do; to record the suggested widths, run `pxsig init --yes` at a terminal,
  or `pxsig init --set capture.widths=… --write`.
- **On an existing config, init proposes the missing keys and writes them after `yes`.** Before, it
  never edited an existing config. Now it asks only what the config does not answer, shows the
  settings, and writes them after a person's typed `yes` (always asked at a terminal), or with
  `--write` when nobody is asked; otherwise the config is not changed and the settings are listed.
  A key the config sets changes only on a person's answer: an agent, CI or a run with `--json`
  (even at a terminal) only adds missing keys, and never a person-only one.
  To update: nothing to do; answer anything else to keep the file as it is.

### Added

- **`pxsig init` for agents: `--plan`, `--answers`, `--set`, `--write`.** `pxsig init --plan
  --json` prints the questions, defaults, detected values and which answers only a person may
  give, and writes nothing. `--answers <file.json>` and `--set key=value` answer them. An agent's
  answer may only fill a key the config does not have and is never a person-only one, such as
  turning `a11y` or text capture off: such an answer is refused, with the command the person runs
  instead.
