### Fixed

- **`pxsig doctor` and `check` no longer re-hash unchanged baselines.** The integrity pair check no longer
  reads and hashes every `.psig` on each run: its cache in the store's `cache/` folder also keeps
  each baseline's size, mtime, ctime and inode with the sha256 its bytes hashed to, and reuses that
  sha256 while all four are unchanged. The engine's answer is still kept by the content's sha256,
  and a file whose stat changed in any way (including a same-size edit that keeps its mtime: the
  ctime still moves) is read and hashed again. On the scale benchmark's store (2,742 baselines)
  the pair check's own time drops from about 15 ms to 6 ms on macOS. The cache's format version
  moves to 2, so the first run after upgrading reads every baseline once.
