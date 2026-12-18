### Fixed

- **`pxsig check` no longer hangs when the engine's exit is never reported.** The check waited for
  each engine command (affected, trim, compare, report, baseline) with no time limit, so an
  engine whose exit was never seen (a zombie, seen in an emulated linux/amd64 container) held the
  check, its lock and its browser for hours at 0% CPU. Each command now ends: an engine still running after
  `PXSIG_ENGINE_TIMEOUT_MS` (default 30 minutes), one that closed its output but whose exit is not
  reported within 10 seconds, or one that writes more than 512 MiB is killed; one ended by a
  signal (a crash, the OOM killer) is reported by its signal instead of as a JSON parse error. In
  each case the check stops with exit 2 and says which command and why
  ([configuration.md](../docs/configuration.md#environment-variables)).
- **The engine sessions behind integrity tracing and `pxsig serve` end their requests when the
  engine goes.** A request still waiting is rejected when the engine exits (with its exit code or
  the signal that ended it), cannot start, stops reading its input, or closes its output; before,
  only a reported exit did that, a start error in the server was thrown uncaught, and a write to
  an engine that had gone could throw EPIPE.
