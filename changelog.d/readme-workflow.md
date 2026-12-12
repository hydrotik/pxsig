### Documentation

- **The README shows the workflow.** Below the two screenshots, an infographic in three lanes.
  Local, the only place a baseline is approved: edit a component, `pxsig check --full`, review
  and approve in the dashboard, commit the baselines. Pull Request / CI: pxsig as a required
  check on the affected stories (`pxsig check --full --since` and `pxsig approve verify`); a pass
  merges, and a change goes back to a person, who approves it locally and pushes the baselines.
  pxsig's Own Release: how pxsig itself is released (`ci.yml`, then `release.yml`). On GitHub the
  image follows the reader's light or dark theme (a `<picture>`). npm shows the packed README with
  its own styles, so the packed README drops the dark-theme `<source>` and keeps the light
  `<img>` only (GitHub keeps both). A `<picture>` source's `srcset="…"` that is one bare URL is
  pinned to the release's tag like an `<img src>`; any other srcset (a descriptor, several URLs,
  padding, an empty value, another spelling) is left as written, and `pack-manifest.mjs --check`
  flags it.
  `scripts/workflow-shot.mjs` draws the infographic on the design system the dashboard uses
  ([docs/product-shots/README.md](../docs/product-shots/README.md)).
