### Fixed

- **A process waiting for a live store lock no longer changes the store on every try.** A `pxsig
  serve` started beside another process that holds a project's store lock tries to take it every 2
  s. Each try created its token file (`reports/.lock-<token>`) and a temporary lock file
  (`reports/.lock.<pid>.<hex>.new`) before it found the lock held, then deleted both, so the store's
  `reports/` folder briefly changed every 2 s while that server was read-only. A command refused by
  a live lock did the same once. pxsig now reads and judges the lock first and gives up while the
  lock is live, before it creates any file; a stale lock, or a quiet one a person takes over, is
  still taken over as before.
