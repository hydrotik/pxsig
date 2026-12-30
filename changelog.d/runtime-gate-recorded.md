### Fixed

- **`check.json` records the runtime gate the check ran with, also through a running server.**
  `pxsig check --warn runtime` beside a server exited by its own gate, but the server wrote its
  own setting into `summary.runtimeGate`, so the dashboard, `summary.md` and `junit.xml` treated
  the errors as failing. `pxsig check` now sends its gate with the check, and the server records
  it; a gate weaker than the server's own is recorded only when a person sent it
  ([spec.md](../docs/spec.md#runtime-signals), [server.md](../docs/server.md)). A server's own
  re-checks record its setting as before. Nothing to do.
