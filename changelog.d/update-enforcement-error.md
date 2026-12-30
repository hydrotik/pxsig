### Breaking changes

- **`check --update` stops on an enforcement setting that does not resolve, as `check` does.** A
  mistyped `PXSIG_ENFORCEMENT` (or an enforcement block that does not resolve) stopped
  `pxsig check` with its message and exit 2, while `check --update` went on silently with the
  runtime gate on `enforce`. It now stops the same way, before anything renders. A server's
  re-check still records `enforce` then, and its log now says why.
  To update: fix the value the message names (`PXSIG_ENFORCEMENT` takes only `enforce`).
