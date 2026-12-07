### Breaking changes

- **`pxsig manifest` takes the store lock.** It wrote the manifest without it, so it could
  rewrite the manifest while the pxsig server or a check was using the store. It now writes under
  `<store>/reports/.lock` like every other command that writes the store: while the server or a
  check holds the lock, it names the holder, writes nothing and exits 2
  ([cli.md](../docs/cli.md#pxsig-manifest---suite-name)).
  To update: stop `pxsig serve` (or wait for the check) before `pxsig manifest`; a story the
  server should check without a new manifest can be named to `pxsig check <story id>`, which
  registers it.
