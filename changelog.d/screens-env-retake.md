### Fixed

- **The environment warning on pxsig's own screens names a re-take that works.** For a project of
  the dashboard's own screens (`source: dashboard-screens`), the `env-mismatch` setup warning in
  `pxsig doctor` and the dashboard's Overview suggested `pxsig check --full --update --kind
  environment`, which `pxsig check` refuses for such a project. It now names the pxsig
  repository's `pnpm screens:check --update --kind environment` (with `PXSIG_LIVE_BIN`, and
  `--project plain` for the plain store). The warning for a Storybook project is unchanged.
