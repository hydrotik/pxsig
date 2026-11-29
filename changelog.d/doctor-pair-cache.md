### Fixed

- **`pxsig doctor` and `check` are about as fast as 0.7.6 again.** The baseline pair check
  (`baseline-pair-mismatch`) asked the engine to decode every baseline on every run; it now keeps
  each answer in the store's `cache/` folder under the sha256 of the whole `.psig` file, so the
  engine reads only baselines whose bytes changed. A changed record or image is a new key and is
  read again; a cache that is not well formed, or from another pxsig or engine build, is ignored.
  Run from a git checkout of pxsig, the dashboard source check also makes two fewer git calls.
