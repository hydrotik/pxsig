### Behaviour changes

- **`pxsig projects` and `pxsig setup --json` no longer print absolute paths.** The `projects`
  heading and `workspace` in its `--json` (and in `pxsig_projects`) are the workspace folder's
  name; `root` in `setup --json` is the repository relative to the current folder (`.` for it), or
  its folder's name when it is outside. An absolute path names the user.
  To update: a script that read an absolute path from these fields resolves the workspace itself
  (for example with `git rev-parse --show-toplevel`).

### Fixed

- **An unknown `--project` and `setup`'s "not installed" note name no absolute path.** The error
  names the workspace file relative to the current folder (or the workspace folder's name), and
  the note the repository's `node_modules` the same way.
