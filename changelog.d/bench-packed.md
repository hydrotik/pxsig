### Changed

- **The scale benchmark times a packed build of the commit, as users install it** (for
  maintainers). `scripts/bench/run.mjs` packs pxsig the way a release does, installs it with the
  engine as its platform package in a temporary folder, and times that against the last release;
  the git checkout paid for git calls an installed pxsig never makes, about 80 ms in `doctor`.
  `--checkout` times `packages/pxsig` in place, for profiling (docs/benchmark.md).
