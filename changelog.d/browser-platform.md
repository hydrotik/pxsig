### Added

- **`pxsig browser start --platform linux/amd64`, and `capture.browserPlatform`.** Runs the
  container image as that platform (`docker run --platform`), so an arm64 machine (Apple silicon)
  renders with the amd64 browser CI uses, emulated. `linux/amd64` and `linux/arm64` are the only
  values; anything else is a setup error naming them. When Docker refuses to replace a local copy
  of the image for the other platform (exit 125, `cannot overwrite digest`), the error names the
  fix, `docker image rm <image>`. `browser.json` and `pxsig browser status` record the platform;
  without the opt-in, `pxsig browser start` on an arm64 machine notes that the image runs natively
  as arm64. The `env-mismatch` finding in `pxsig doctor` names the opt-in when only the CPU
  architecture differs on the same OS (`os.arch x64→arm64`)
  ([container.md](../docs/container.md#architecture)).
  To update: nothing to do; nothing changes unless you pass `--platform` or set
  `capture.browserPlatform`.

### Fixed

- **docs/container.md no longer says the image runs as amd64 on Apple silicon.** Docker runs the
  multi-arch tag's arm64 variant there, natively, and its renders can differ slightly from CI's on
  x64; the page now says so, and how to opt in to amd64 for both modes
  ([container.md](../docs/container.md#architecture)).
