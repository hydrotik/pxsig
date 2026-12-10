### Added

- **UI contract 1.12.0: `DialogTitle` and `DialogDescription` take `title`.** The inspector cuts a
  long entry id and its reasons with an ellipsis and passes the whole text as `title`, which the
  contract did not list, so the plain adapter and `examples/custom-ui` dropped it and the cut text
  had no tooltip. Both now forward it ([contract changes](../docs/ui/contract-changes.md#1120)).
  An adapter written for 1.11.0 keeps building; to show the tooltip, forward `title` and set
  `"contract": "1.12.0"` in its `conformance.json`.
