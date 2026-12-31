### Changed

- **The dashboard bundle leaves out the JSDoc comments of the packages it bundles.** The prebuilt
  dashboard and `pxsig dashboard build` with Vite 8 drop the `/** … */` comments of modules under
  `node_modules` (recharts, @base-ui, @floating-ui and others), which made up most of the bundle's
  comments. Licence and copyright comments, bundler annotations, the comments of every file outside
  `node_modules` and those of `@hydrotik/*` packages stay, and the bundle is still unminified.
