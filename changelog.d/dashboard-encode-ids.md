### Fixed

- **The dashboard finds an entry's images when its id holds `#`, `?` or `%`.** The inspector, the
  story grid and the scenario views now percent-encode the entry id, and a scenario's tag and name,
  in the URLs of its renders, diffs and diff page, so the browser no longer cuts the path at `#` or
  `?` and the server no longer fails to decode a `%`, or decodes it to another name. A static report
  finds them the same way.
