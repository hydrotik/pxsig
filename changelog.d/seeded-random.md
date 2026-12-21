### Behaviour changes

- **`Math.random` in a capture is seeded, not a constant.** Every page used to get
  `Math.random = () => 0.5`, so every call returned the same value: code that makes ids from it got
  the same id each time. Stories that store their state under such an id were reported to collide,
  so all but one rendered the wrong content, with nothing flagged. Capture now installs a seeded
  generator that gives a new value on each call. Each story renders from a seed made from its id,
  so, in the usual case, what it draws while rendering does not depend on the stories rendered
  before it (the exceptions are listed in `packages/pxsig/src/lib/capture/seeded-random.mjs`). For
  this, after a page load in which something drew from `Math.random` after the story's reseed (the
  story itself, or the renderer while it loads, as React DOM did in a built React Storybook), a
  story without a play function (as the manifest records it) whose first render has finished is
  rendered once more, its loaders, `beforeEach` and `afterEach` included. A story with a play
  function is not, so when loaded fresh it draws after the renderer's values. The React render
  counts (`mount`) of a story rendered once more come from that render. Stories that draw something
  visible from `Math.random` (random data, colours, positions), and stories that rendered the wrong
  content because of colliding ids, render differently from their baselines after upgrading.
  To update: re-check, review the stories that changed for this reason and approve them.

### Fixed

- **Ids made with `Math.random()` are no longer all the same in a capture.** Each call returns a new
  value, and, in the usual case, each story renders from a sequence of its own.
