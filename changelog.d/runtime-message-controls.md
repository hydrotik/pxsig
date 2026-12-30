### Fixed

- **`junit.xml` stays well-formed whatever text it holds.** `pxsig report` drops the characters
  XML 1.0 forbids (C0 control characters other than tab, line feed and carriage return, U+FFFE
  and U+FFFF) from the text it writes to
  `junit.xml`, where one of them made the file ill-formed. Nothing to do.
