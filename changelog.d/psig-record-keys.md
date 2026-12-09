### Fixed

- **`pxsig attach` and `pxsig pack` keep record keys a later version adds.** A key this version does
  not know inside a baseline's record, its `config` or its `detail` was dropped when the record was
  written back, and the read-back check did not notice. Such keys are now kept (after the keys this
  version knows), and both commands compare the record they write with the one they read key for
  key, a `"detail": null` counting as no detail, so a dropped key fails the command. `attach` checks
  before it writes, so a failed check leaves the file as it was. Baselines written by earlier
  versions are written back byte for byte, as before ([spec.md](../docs/spec.md#writing-rules)).
- **A failed `.psig` write leaves no temporary file.** The engine writes a `.psig` to a temporary
  file beside it (`<name>.tmp<pid>`) and renames it into place, but left that file behind when the
  write or the rename failed. Each write now uses a new temporary name (`<name>.tmp<pid>-<n>`),
  syncs it to disk before the rename, and removes it when the write or the rename fails.
