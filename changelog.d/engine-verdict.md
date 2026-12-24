### Breaking changes

- **The engine's `check --format` refuses a format it does not know.** `pxsig check` in the engine
  binary printed its human output for any `--format` other than `json`, `junit` and `markdown`, so
  a typo (`jsno`) went unnoticed. It now exits 2 with `unknown check format` before checking
  anything; `human`, `json`, `junit` and `markdown` are taken, as
  [cli.md](../docs/cli.md) lists them.
  To update: pass one of those four; the Node CLI passes no `--format` to the engine's `check`.
- **`pxsig serve` refuses a number param it cannot hold.** A `tolerance` of 300 was taken as 44
  (`diff`, `check`, `trim`), and a negative number, a fraction or a string fell back to the
  default. A number the param's type cannot hold, a negative number, a fraction or a string is now
  refused with the param's name, as the command line refuses it: a config `trim.tolerance` of 300,
  which `pxsig check` already refused, now also fails the server's re-checks instead of trimming
  with 44.
  To update: keep `trim.tolerance` within 0–255 and `trim.pad` a whole number
  ([configuration.md](../docs/configuration.md)); a client of `pxsig serve` sends whole numbers in
  range.

### Added

- **Check rows carry codes a reader can match.** A row whose entry has no baseline yet has
  `code: "no-baseline"`, and `masksBlocked` lists each cause as `causes: [{ code, reason }]`
  (`container`, `reason`, `unmeasured`, `overflow`, `coverage`, `root`), the reason being the one in
  the row's `reasons` ([spec.md](../docs/spec.md#masks)). pxsig tells a new entry by `code`, and it and
  the dashboard tell the causes of a block apart by `causes`, instead of by the start of the
  message text; the messages are unchanged. A row without the codes (from an older engine, or a
  check.json it wrote) is still read by its messages.

### Changed

- **`check` decodes each render once.** A failing row decoded its render twice and read the file
  more than once; a signature skips the alpha arithmetic for opaque pixels, with the same bytes. On
  the dashboard's 212 screen renders (most of them 1280×900) at `-j 1`, a check where every row
  fails took about 26% less CPU time, and one where every row passes about 12% less.

### Fixed

- **A row that fails only on its masks gets its diff artifacts, and its cache entry is reused.**
  Under the default `--artifacts failed`, the engine wrote artifacts by the verdict before the
  masks were weighed, so a row failed by a masks change or block had no diff page, no `pixels`, and
  was computed again on every cached run. The verdict is now made in one place, the masks
  included, for `check`, `compare` and the server's `compare`, and everything after it reads the
  final one.
- **`check --cache` sees `--base-png-dir`.** For a baseline without an image, a row's `pixels` and
  `textDiff` come from `<base-png-dir>/<id>.png`, which was not part of the cache key: a cached row
  kept the diff of whichever base render it first met.
