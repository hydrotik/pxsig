### Documentation

- **SECURITY.md's capability table names the current files.** The "Network: requests" row lists
  every module that calls `fetch` (`src/check/via-server.mjs` and `src/lib/repair/apply.mjs`, where
  that code now lives), and the "Dynamic import" row adds the React analysis worker
  (`src/lib/react/worker.mjs`, the project's own Babel and React Compiler), Playwright's other
  loaders, the dashboard source's build files and the bin's hand-off to a workspace's own install.
