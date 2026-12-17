### Behaviour changes

- **`Math.random` in a capture is seeded, not a constant.** Every page used to get
  `Math.random = () => 0.5`, so every call returned the same value: code that makes ids from it got
  the same id each time. Stories that register elements by such an id were reported to collide, so
  all but one rendered the wrong content, with nothing flagged. Capture now installs a seeded
  generator that gives a new value on each call, and every story starts from the same seed, also
  when stories of one file are switched in place, so a story's values do not depend on the stories
  rendered before it. A story that draws something visible from `Math.random` (random data,
  colours, positions), and a story that rendered the wrong content because of colliding ids,
  renders differently from its baseline after upgrading.
  To update: re-check, review the stories that changed for this reason and approve them.

### Fixed

- **Ids made with `Math.random()` no longer collide in a capture.** Each call returns a new value.
