### Fixed

- **The engine writes each `history.ndjson` line in one write call, and `browser.json` whole.** The
  check's history line was handed to the file in several writes, so a forced stop could leave part
  of a line; it is now one write call, as [platforms.md](../docs/platforms.md#stopping-the-server)
  says of every log line. `pxsig browser start` writes `node_modules/.cache/pxsig/browser.json` to a
  temporary file and renames it into place.
