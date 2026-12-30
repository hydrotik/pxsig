### Fixed

- **The release's npm SBOM lists the two font packages bundled into the dashboard.**
  `@fontsource-variable/inter` and `@fontsource-variable/jetbrains-mono` (OFL-1.1), whose fonts the
  dashboard ships, were missing; each component names the stylesheet and font files that hold it.
  A dashboard build now fails its check (`scripts/check-dashboard-build.mjs`) when a
  bundled package has no version or no licence ([releasing](../docs/releasing.md)).
