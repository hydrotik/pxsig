### Fixed

- **The dashboard inspector's key help no longer jumps down when the renders arrive.** While the
  renders loaded, the row of keyboard keys under the stage sat right under the loading note, and
  moved to the foot of the stage once the images were drawn: a layout shift on a slow first load.
  It now sits at the foot from the start, and also when renders are missing.
