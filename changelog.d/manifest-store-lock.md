### Breaking changes

- **`pxsig manifest` takes the store lock.** It wrote the manifest without it, so it could rewrite
  the manifest while the pxsig server or a check was using the store. It now writes under
  `<store>/reports/.lock`, like `check`, `migrate --apply` and `doctor --repair --apply`: while
  another writer holds the lock, it names the holder, writes nothing and exits 2. When the holder's
  heartbeat stopped more than 10 minutes ago, a person at a terminal may type `TAKE OVER`; without a
  person it exits 3, and when the phrase is not typed, 1; when its own lock is taken over while it
  reads the stories, it writes nothing and exits 2
  ([cli.md](../docs/cli.md#pxsig-manifest---suite-name)).
  To update: stop `pxsig serve` (or wait for the check) before `pxsig manifest`; a story the server
  should check without a new manifest can be named to `pxsig check <story id>`, which registers it.
