### Fixed

- **`pxsig dashboard check` captures a screen whose last action is a click without a hover.** The
  pointer stayed on the clicked target, and whatever ended up under it (the target itself, or a
  control behind the dialog it opened) showed its hover in some captures and not others: the
  inspector report dialog's header button differed between two runs of the same build. After a
  click as the last action the pointer now goes to the corner and the page settles before the
  capture, as it already did after a scroll.
