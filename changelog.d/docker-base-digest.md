### Security

- **The container image's base is pinned by digest.** From 0.7.9 on, `ghcr.io/hydrotik/pxsig` builds on
  `mcr.microsoft.com/playwright:v<playwright>-noble` by the digest recorded in
  `docker/base-images.json`, so a moved upstream tag cannot change a build; the base changes only
  when `docker/base-images.json` changes on the branch the workflow runs from (main, for a release
  build) ([container](../docs/container.md#base-image)).
