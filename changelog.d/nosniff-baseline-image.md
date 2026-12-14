### Security

- **A baseline image served by `pxsig serve` now carries `X-Content-Type-Options: nosniff`.** The
  dashboard's pages, its files and a project's renders, diffs and rejection packets already did;
  the baseline image read out of a `.psig` (`/p/<project>/renders/base/<id>.png`) did not, so a
  browser could guess its type. Nothing to do.
