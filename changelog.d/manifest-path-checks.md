### Breaking changes

- **A manifest entry whose id is not one file name, or whose `sig` leaves the workspace, the store
  and `srcRoot`, is refused.** An id is not one file name when it is empty, `.` or `..`, or holds a
  `/`, a `\` or a control character; pxsig makes such an id from a state or mode name with one of
  those characters. `pxsig manifest` stops at such an entry and writes nothing. Every command that
  reads a committed manifest (main or suite) to use its ids or `sig` paths refuses one that holds
  such an entry, or a `sig` outside the workspace, the store and `srcRoot` (as written or through a
  symbolic link), naming the entry. A state or mode name that is a file name but not lower-case
  letters, digits and hyphens is still only a warning.
  To update: rename any state or mode whose name holds `/`, `\` or a control character, and fix or
  remove any hand-edited `sig` that points outside those folders, then run `pxsig manifest` again
  (it replaces an earlier `sig` that fails the check with the default path).

### Security

- **pxsig checks manifest ids and baseline paths before it uses them as file paths.** Every
  command that reads a main or suite manifest to use its ids or `sig` paths checks each entry
  first: an id must be one file name, and a `sig` a `.psig` or `.pxsig.json` file inside the
  workspace, the store or `srcRoot`, both as written and with symbolic links followed. A manifest
  that fails is refused with the entry named. The engine refuses a manifest whose ids fail the
  check, but it does not check `sig` paths itself: run it through `pxsig`, which checks them
  first. Manifests whose entries pxsig wrote with their default paths pass (on Windows too when the
  store or `srcRoot` is on another drive), unless a folder on the path is a symbolic link out of
  the workspace, the store and `srcRoot`. Nothing to do.
- **`pxsig trim --only` ids and React analysis cache keys are checked before they are used as file
  names.** An `--only` id that is not one file name is an error. A cache key that is not 64
  lower-case hex digits is a cache miss and is never written. Nothing to do.
