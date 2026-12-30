### Breaking changes

- **`check --update` stops on an enforcement setting that does not resolve, as `check` does.**
  `check --update` did not read the enforcement setting, so a mistyped `PXSIG_ENFORCEMENT`, or an
  unknown gate in `--warn` or `--enforce`, went unnoticed there while `pxsig check` stopped with
  its message and exit 2. It now reads it, for the runtime gate, and stops the same way before
  anything renders.
  To update: fix the value the message names (`PXSIG_ENFORCEMENT` takes only `enforce`; `--warn`
  and `--enforce` take the gate names it lists).
