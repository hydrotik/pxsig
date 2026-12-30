### Fixed

- **`junit.xml` stays well-formed whatever text it holds.** `pxsig check`, and the engine's
  `report --format junit` and `check --format junit`, drop the characters XML 1.0 forbids (C0
  control characters other than tab, line feed and carriage return, U+FFFE and U+FFFF) from what
  they write to `junit.xml` (`junit-<suite>.xml` for a suite), where one of them made the file
  ill-formed. Nothing to do.
