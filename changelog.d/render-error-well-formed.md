### Fixed

- **A render error with an emoji or a lone surrogate no longer stops the check's reports.** The
  first line of a Storybook error page or a Vite error overlay was cut at 200 UTF-16 code units,
  which could split an emoji in two, and a story could throw a message holding a lone surrogate.
  The row's `error` in `check.json` then held half a character, the engine refused the file, and
  `pxsig check` exited 2 without writing `summary.md` or `junit.xml`. The cut now keeps a
  character whole, and pxsig writes a lone surrogate in a `check.json` string as U+FFFD. Nothing
  to do.
