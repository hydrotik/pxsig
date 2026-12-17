### Behaviour changes

- **`Math.random` in a capture is seeded, not a constant.** Every page used to get
  `Math.random = () => 0.5`, so code that makes ids from it gave every call the same id: stories that
  register elements by such an id collided, and all but one rendered the wrong content, with nothing
  flagged. Capture now installs a seeded generator: the same values on every run, a new value on each
  call. A story that draws something visible from `Math.random` (random data, colours, positions)
  renders differently from its baseline once.
  To update: re-check, review the stories that changed for this reason and approve them.

### Fixed

- **Stories that make ids with `Math.random()` render correctly.** See Behaviour changes.
