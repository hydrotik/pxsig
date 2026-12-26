### Fixed

- **The dashboard inspector's pixel diff of two very different sizes no longer allocates their
  product.** It made a mask, two canvases and their pixel buffers of the larger width times the
  larger height: for an n×1 render against a 1×n baseline, each held n² pixels. Past the engine's
  bound (the two sizes together cover more than 4 times the larger image's area), the inspector
  counts the changed pixels only, as the engine does: no changed-pixel view, no highlight and no
  regions, with the Highlight and Regions switches disabled; the Changes section says so, and the
  change stepper reads "Counts only". The Pixel diff mode then shows the difference blend.
