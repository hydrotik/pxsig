### Fixed

- **A decision refreshes the integrity ledger.** After Approve, Reject, Mark reviewed, an
  accessibility decision or prune, or an undo, the server now runs the integrity pass (debounced),
  so the dashboard's Unreviewed count and each entry's integrity state follow within a couple of
  seconds. Before, a decision that wrote no baseline left them as they were until the next check or a
  watched file changed: after Mark reviewed the Coverage view's Unreviewed tile kept its count.
