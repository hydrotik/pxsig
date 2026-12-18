# pxsig — agent notes

This is a public repository. What must never be committed is in CONTRIBUTING.md ("What never goes
into this repository"); CI checks files and paths, and only the maintainer's machine has the list
of names that must not appear.

- **Reading another repository** (a peer design system, a consuming app, a sibling checkout): use
  the `peer-reader` agent, which reports in neutral terms. Do not copy names, identifiers, paths or
  code from it.
- **After any such work**, and before pushing that branch or opening its pull request, run
  `/scrub` (or `node scripts/check-clean.mjs --require-terms --since origin/main`, with
  `--text <pr-body.md>` for the PR body).
- Private notes go in `.local/` (git-ignored).
- **Tests** go at the lowest layer that can observe the behaviour (CONTRIBUTING.md, "Test layers"):
  in process before a spawned CLI, a CLI before a browser. When only an end-to-end test can reach
  some logic, move the logic into a module a unit test can call, rather than adding the test. A new
  test file that starts a process or a browser needs a `// test-layer: <layer> — <reason>` line.
- **Versions:** which number a release bumps is decided in docs/releasing.md ("Which number goes
  up"): fixes are patches even when listed under Breaking changes; a minor is for significant
  features or deliberate workflow and API changes.
