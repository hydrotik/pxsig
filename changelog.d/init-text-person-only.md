### Behaviour changes

- **In `pxsig init`, only a person turns text capture off.** An agent's answer `text=no` (or a
  `--json` run's) is now refused, like turning `a11y` off, with the command the person runs
  instead. With text capture off, renders write no text record, so `pxsig check` gives no text
  labels ([cli.md](../docs/cli.md#pxsig-init-dir)).
  To update: nothing to do; to turn it off, run `pxsig init --set text=no` at a terminal, or set
  `"text": false` in `pxsig.config.json`.
