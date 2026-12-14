### Added

- **The engine's "same change?" verdict.** `pxsig group --input group.json [--json]` (and the
  `group` method of `pxsig serve`) compares the changes of a group of entries, a story's widths,
  without AI: their colour swaps, the elements that changed and how, text changes and reflow, and
  whether each is a colour or a shape change. It answers `same`, `different` (naming the width to
  open on) or `unsure` (saying why), with a confidence and the evidence for each width. It informs
  and never decides: no approval or gate reads it, and its exit code is 0. `pxsig check` does not
  call it yet ([cli.md](../docs/cli.md#the-engine-binary)).
