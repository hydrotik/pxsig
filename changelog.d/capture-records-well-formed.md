### Fixed

- **A lone surrogate in a page's text no longer stops a story's baseline.** The text record
  (`<id>.boxes.json`) and the masks record (`<id>.masks.json`) were written with a lone surrogate
  from the page (text cut in half by a component, a `data-volatile` reason) as a `\ud83d` escape,
  and the masks record's element names were cut at 120 UTF-16 code units, which could split an
  emoji in two. The engine refused such a record as "not JSON", so `check --update` and an
  approval wrote no baseline for that story. pxsig now writes a lone surrogate as U+FFFD in
  these records and in the other JSON it encodes for the engine (files `pxsig migrate --apply`
  copies from an old store are copied as they are), and the element-name cut keeps a character
  whole. Nothing to do.
