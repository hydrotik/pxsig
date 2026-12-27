### Fixed

- **The readiness tally keeps every run after a cut line.** A line of `readiness.ndjson` left cut
  short (a run stopped mid-write) no longer swallows the next run's line, and trimming old lines
  replaces the file in one step, so a crash during it never leaves the tally empty or cut
  ([configuration.md](../docs/configuration.md#enforcement)).
