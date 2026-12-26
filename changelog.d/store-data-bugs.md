### Breaking changes

- **The `pxsig/psig` readers refuse a `.psig` the format's reading rules refuse.** `readHeader`,
  `readSection`, `readImage` and `hasImage` read a container version other than 1, an `encryption`
  other than `"none"` (a missing one included) or a malformed section table as no `.psig`, and
  `readSection` and `readImage` return null for a section without a sha256 or whose bytes do not
  match its length and sha256. `pxsig doctor` skips a file with another container version,
  encryption or a malformed section table, and the integrity ledger counts it as a baseline without
  an image. A section that fails its sha256 is caught only when `readSection` or `readImage` reads
  it.
  To update: nothing to do for baselines the engine wrote (it has always written container 1,
  encryption `"none"` and a sha256 per section); replace a damaged baseline by approving its render
  again.
- **Damaged store files are refused instead of read as empty.** The server's decisions refuse an
  empty, unparsable or non-object `a11y.json`, `reports/review.json`, `reports/a11y-review.json` or
  `reports/rejections.json`, which used to read as `{}`. They answer 409 with a message that names
  the file relative to the workspace root (`app/.pxsig/a11y.json`), or by its folder and itself for
  a store outside the workspace, never by an absolute path; a batch skips each entry it would
  decide, with that message. `pxsig check`, a server check, `pxsig a11y --prune` and `pxsig
  snapshot` refuse such an `a11y.json`. A server check does so before it renders. `pxsig check`
  already stopped on an `a11y.json` that does not parse, and now also stops on one that holds
  something other than a JSON object.
  To update: fix or delete the damaged file, then run the command or decide again.

### Fixed

- **The dashboard no longer empties an `a11y.json` it cannot read.** Approving a change with
  accessibility violations, undoing that approval, every accessibility decision and the server's
  `pxsig a11y --prune` read `a11y.json` with an empty fallback when it did not parse (a merge that
  left conflict markers in it, say), and the decisions wrote back only the entry just decided,
  dropping every other entry's accepted rules. They now refuse with 409 and a message that names the
  file (a batch skips each entry it would decide, with that message), and nothing is written; an
  approval or undo checks the file before it writes or restores that entry's baseline. The server's
  own `reports/review.json` and `reports/a11y-review.json` are read the same way. `pxsig check`
  (with or without `--update`, and in warn mode) names the file in the same message, and reads an
  `a11y.json` saved with a byte order mark. `pxsig check --update` reads `a11y.json` before it asks
  or writes anything, so a damaged one stops it with every baseline as it was; before, it replaced
  the baselines first and then stopped.
- **A check no longer removes or empties a review file it cannot read.** After each check, `pxsig
  check` and the server rewrite `reports/review.json` and `reports/a11y-review.json` with the
  decisions the check keeps. A file that did not parse was read as empty: `pxsig check` then deleted
  it and the server wrote `{}` over it. The check now leaves both files as they are and prints a
  warning that names the file (the server logs it).
- **Open rejections are no longer dropped when `reports/rejections.json` cannot be read.** It read
  as no open rejections, so the next reject wrote a file holding only that rejection over it, and
  the server's start removed every packet. A reject now refuses with 409 before it writes anything
  (a batch skips each entry it would decide, with that message), and the packet sweep removes
  nothing. Closing a rejection, recording its packet and a check's update of the open rejections
  used to do nothing silently on such a file. Now a decision or a dismiss refuses with 409, and
  `pxsig check` and a server check leave the file as it is and print or log why.
- **A rejected suite entry gets a full packet.** Rejecting an entry of a suite manifest built its
  packet from the main `check.json` and `manifest.json`, which do not hold it, so the packet had the
  current render only: no baseline, crops or metrics until the next check of that suite. It is now
  built from the suite's own check report and manifest.
- **One corrupt baseline no longer stops `pxsig report`.** `readSection` and `readImage`
  (`pxsig/psig`) threw on a `.psig` whose header did not parse, though they are typed to return
  null; `pxsig report` aborted and the dashboard answered 500 for that baseline's image. They now
  return null, and the report and the dashboard go on without that image.
- **The JS `.psig` reader applies reading rules 1–3 to the section it returns**
  ([spec.md](../docs/spec.md#reading-rules)): the container version, the encryption, and that
  section's length and sha256. `pxsig approve plan` compares the baseline image it reads this way
  with the new render.
- **`pxsig approve undo` says when its re-check did not happen.** It printed "Re-checked against the
  restored baselines." even when the re-check threw, timed out, queued nothing or ended without
  writing a report. It now prints that note only when every restored entry has a result written
  since the re-check started, and otherwise `Not re-checked: <why>` and the `pxsig check <ids>` that
  re-checks them.
