### Security

- **Runtime messages keep no control characters, and junit.xml stays well-formed.** A message a
  story's page logs (`runtime` in `check.json`) now has terminal escape sequences (colours, cursor
  moves, titles, links), other control characters and bidirectional controls removed, and a lone `\r`, NEL, U+2028 or
  U+2029 ends its first line, as `\n` does ([spec.md](../docs/spec.md#runtime-signals)). They
  reached the terminal and CI log as they were, where a terminal acts on them, and one escape
  character made `junit.xml` ill-formed. `pxsig report` also drops the characters XML 1.0 forbids
  from any text it writes to `junit.xml`. Nothing to do.

### Fixed

- **A story that replaces pxsig's runtime hook no longer stops the check.** When what the page
  returns for its runtime messages is not the shape pxsig's hook writes, the entry counts as not
  read (`unread`, one warning) instead of the whole check failing with no rows; its browser context
  is closed in every case. Nothing to do.
