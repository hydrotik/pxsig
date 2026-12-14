### Added

- **MCP: `pxsig_setup_plan`, `pxsig init`'s plan as data.** For the folder the MCP server serves,
  or a project its workspace lists, it returns the plan `pxsig init --plan --json` prints, with
  folder settings shown as their path from the served folder, or `(outside the project)`: every question with its
  default, what was detected (the breakpoint width candidates among them), which answers only a
  person may give, and `undecided` (the widths, left to a person). Read-only: an agent applies
  answers only with `pxsig init [dir] --set <key>=<value> --write`, under the agent's rules, and asks its
  user to run person-only answers in a terminal ([mcp.md](../docs/mcp.md#setting-a-package-up)).
