### Breaking changes

- **The engine binary's `serve` (one JSON request per line over stdio) no longer answers
  `baseline`, `react-plan`, `react-diff`, `compare` or `perf`.** Nothing pxsig ships sent these
  five methods to it (the repository's `tools/bench.mjs` timed `compare`): pxsig runs the engine
  commands `baseline`, `react-plan`, `react-diff` and `compare` as processes, and nothing called
  `perf`. Those four commands are unchanged. The performance statistics behind `perf` are removed
  with it. The methods that stay are `ping`, `capture`, `check`, `trim`, `diff` and `affected`
  ([cli.md](../docs/cli.md#the-engine-binary)).
  To update: a program that sent one of these methods to the engine's `serve` runs the engine
  command of the same name instead; nothing to do otherwise.

### Changed

- **The dashboard's Diagnostics section shows one figure per compare: the CLI process.** The
  chart of a CLI process against a request to the engine's `serve` is gone with that method;
  `tools/bench.mjs` times the process only, and `perCall` in its `bench.json` no longer has
  `serveMs`.
