### Fixed

- **`pxsig browser start` picks an image that exists.** Without `--image` it named the tag from
  the project's exact Playwright version (`<pxsig>-pw1.58.0`), for which no image is built unless
  that exact version is in the list the image workflow builds. It now picks the built version
  with the project's Playwright major.minor (Playwright needs only that to match a browser
  server), the highest patch when several, from the list that now ships in the package
  (`src/lib/playwright-versions.json`, moved from `docker/`). When no built version has that
  major.minor, it exits 2 naming the built versions and `--image`, which still overrides
  ([container.md](../docs/container.md#mode-ii-only-the-browser-in-the-container)).
