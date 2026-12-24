### Fixed

- **The engine's pixel diff of two very different sizes no longer allocates their product.** An
  n×1 render checked against a 1×n baseline made a mask of n² pixels (400 MB for two
  20,000-pixel images). When the two sizes together cover more than 4 times the larger image's
  area, the engine's pixel diff (`pxsig diff`, the server's `diff`, a check row's `pixels`) gives
  the changed-pixel count with `sizeOnly: true`, no regions and no mask file; the verdict is
  unchanged ([spec.md](../docs/spec.md#pixel-diff)). `pxsig report` refuses an image for such an
  entry: use `--no-image`.
