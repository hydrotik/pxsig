### Documentation

- **The engine's exit codes for `check` are stated as they are.**
  [docs/cli.md](../docs/cli.md#the-engine-binary) said an IO error exits 2. In `check`, an entry
  the engine cannot read (a missing PNG, an unreadable baseline) is a failed entry, so the run
  exits 1; 2 is an error that stops the whole run.
- **SECURITY.md lists every network request pxsig makes.** Besides the pxsig server, pxsig reads
  the project's Storybook index (`<storybook.url>/index.json`), connects to a browser server a
  person names (`--browser`, `capture.browserEndpoint` or `PXSIG_BROWSER_WS`), and
  `pxsig browser start` has Docker pull `ghcr.io/hydrotik/pxsig` when the image is not on the
  machine. The row said pxsig talks only to its own server.
- **`pxsig_review`'s description says whose rejections it clears.** `unreview` and
  `a11y-unreview` clear a rejection an assistant made (`via: mcp`).
