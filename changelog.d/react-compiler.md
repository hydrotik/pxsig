### Changed

- **The dashboard is compiled with the React Compiler, so it re-renders less.** Every component and
  hook of the dashboard compiles with `babel-plugin-react-compiler` 1.0.0, with no bail-out, and the
  build fails if one ever bails out. On the shipped (reference) dashboard, opening the inspector
  renders 492 components instead of 614, moving to the next entry 408 instead of 586, and the
  Review section 943 instead of 981; with the plain adapter, typing a search into a list of 1,000
  entries renders 120 instead of 224. The shipped script, `classic/assets/app.js`, grows from
  3,211,038 to 3,466,725 bytes (652,605 to 711,824 gzipped) with the memoization the compiler
  adds. Screens do not change. `pxsig dashboard build` in a project builds without the compiler,
  as before, and needs no Babel.
