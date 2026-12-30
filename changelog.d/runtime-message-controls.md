### Fixed

- **JUnit XML stays well-formed whatever text it holds.** `pxsig check` (its `junit.xml`,
  `junit-<suite>.xml` for a suite) and the engine's `report --format junit` and
  `check --format junit` drop the characters XML 1.0 forbids (C0 control characters other than
  tab, line feed and carriage return, U+FFFE and U+FFFF) from the JUnit XML they write or print,
  where one of them made it ill-formed. Nothing to do.
