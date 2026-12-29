### Breaking changes

- **A `reports/rejections.json` whose `visual` or `a11y` is not a JSON object is refused.** A
  decision answers 409 with a message that names the key, and a check says the rejections were not
  updated, instead of reading that key as no open rejections and replacing it on the next write.
  To update: fix the file (pxsig writes an object under each key), then decide again.

### Changed

- **`pxsig serve` loads a suite's run manifest again only when it changed.** A decision on a
  suite's entry loaded the suite's run manifest on every request; it now does so once the manifest
  file changes or the store lock is taken or lost. Queuing a check and a group decision still load
  it each time.

### Fixed

- **A full check stops on a suite manifest with an unsafe entry before it renders.** `pxsig check`
  read the suite manifests (`manifest.<suite>.json`) only after it had rendered every entry and
  written `reports/check.json`. It now reads them first, and exits 2 naming the entry before it
  renders or writes a report.

### Security

- **`pxsig serve` checks an entry's baseline path again before it reads or writes the
  baseline.** Approve, undo, mark reviewed, its undo and a visual reject check the entry's id and
  `sig` again when they are made; so do a rejection packet before it copies the baseline, and the
  server before it serves a baseline's image or header. A symbolic link made at the baseline's path
  after the server read the manifest, which leads out of the workspace, the store and `srcRoot`, is
  refused: the decision with 409 and nothing written, the packet left unwritten with the reason,
  the image or header with 404. Nothing to do.
