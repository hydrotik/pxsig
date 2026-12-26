### Fixed

- **A manifest entry whose id holds a lone surrogate is refused, naming the entry.** Such an id
  (`"a--b\ud800"` in the JSON) is not valid Unicode. pxsig accepted it, and then `pxsig serve` and
  a static report failed for the whole project with `URIError: URI malformed`; the engine already
  refused the manifest as invalid JSON. Now every command that checks a manifest's ids refuses it
  ("has an id that is not valid Unicode (a lone surrogate)"), as it refuses an id with `/`, `\` or a
  control character ([spec.md](../docs/spec.md#entry-id)). Nothing to do: such an id could not be
  reviewed before either.
