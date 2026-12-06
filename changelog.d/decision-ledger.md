### Fixed

- **A decision refreshes the integrity ledger.** After Approve, Reject, Mark reviewed, an
  accessibility decision or prune, or an undo, the server now runs the integrity pass (debounced),
  so the dashboard's Unreviewed count and each entry's integrity state follow within a couple of
  seconds. Before, they changed only at the next check or when a baseline, a render or the manifest
  changed on disk: after Mark reviewed the Coverage view's Unreviewed tile kept its count.
