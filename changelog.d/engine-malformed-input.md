### Breaking changes

- **The engine rejects a baseline whose `config.grid` is over 256, or whose `detail.tile` is 0 or
  over 256.** The engine's captures write grids of 8 to 256 and 16 px detail tiles, but reading
  checked only that a grid is at least 8 and that a tile is a multiple of its block. A grid of 2^32
  made the signature's length check overflow, so a record with an empty `sig` passed and the engine
  aborted (`pxsig check`, `compare`, `pairs` and `serve`). A detail `tile` of 0, or `cols` × `rows`
  that overflow, aborted the compare too. Such a record is now an error for its entry
  ([spec.md](../docs/spec.md#1-signature-record-spec-v1)).
  To update: nothing to do; the engine's captures never write such a record (`pack` now refuses one
  too).

### Behaviour changes

- **`pxsig react-compile` exits 2 when it cannot start its compiler worker.** It reported
  `compiler-error` for every file instead, after trying once more per file, so a missing executable
  or a process limit read as the compiler failing on your code.
  To update: nothing to do; with the built-in compiler, `pxsig react` and `pxsig doctor` say
  "compiler analysis skipped" and why.

### Fixed

- **A text box with a negative width no longer aborts the check.** The text classifier sliced the
  changed-pixel mask with an end before its start when a box in a render's `<id>.boxes.json` or a
  baseline's `boxes` section had `w < 0`; such a box now holds no pixel.
- **`pxsig affected` no longer hangs on a symlink loop.** The source walk followed symlinked folders
  with no check, so two links back to their own folder (`l1 -> .`, `l2 -> .`) made it run without
  end. A folder is not entered again from inside itself, so a loop ends; symlinked folders are
  still followed, and a folder reached by a link and by its own name is listed under both.
- **`pxsig trim` replaces each render it crops instead of rewriting it in place.** A trim stopped
  part-way (the check's engine timeout) could leave a truncated PNG; each render is now written to
  a temporary file beside it and renamed, as baselines are.
