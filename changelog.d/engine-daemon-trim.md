### Breaking changes

- **The engine binary's `serve` (one JSON request per line over stdio) no longer answers
  `baseline`, `react-plan`, `react-diff` or `perf`.** Nothing in pxsig sent these four methods to
  it: pxsig runs the engine commands `baseline`, `react-plan` and `react-diff` as processes, and
  nothing called `perf`. Those three commands are unchanged. The performance statistics behind
  `perf` are removed with it. The methods that stay are `ping`, `capture`, `compare`, `check`,
  `trim`, `diff` and `affected` ([cli.md](../docs/cli.md#the-engine-binary)).
  To update: a program that sent one of these methods to the engine's `serve` runs the engine
  command of the same name instead; nothing to do otherwise.
