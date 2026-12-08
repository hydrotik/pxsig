### Behaviour changes

- **`pxsig projects`, `pxsig setup --json` and `pxsig manifest --json` no longer print absolute
  paths.** The `projects` heading and `workspace` in its `--json` (and in `pxsig_projects`) are
  the workspace folder's name; `root` in `setup --json` is the repository relative to the current
  folder (`.` for it), or its folder's name when it is outside; `path` and `source.staticDir` in
  `manifest --json` (and the paths in its heading) are relative to the workspace (the folder's
  name when it is outside it). An absolute path names the user. The MCP recipes `setup` prints
  (its `files[].text`) still hold an absolute path: of `pxsig.mjs` for Windsurf and Cline, and of
  the repository as Codex's `cwd`, as before: the assistant needs it to find the server.
  To update: a script that read an absolute path from these fields resolves it from the workspace
  root, the folder that holds `pxsig.workspace.json` (or, without one, `pxsig.config.json`).

### Fixed

- **An unknown `--project` and `setup`'s "not installed" note name no absolute path.** The error
  names the workspace file relative to the current folder, or by its file name when that would
  need `../`; with no workspace file, it names the workspace folder's name. The note names the
  repository's `node_modules` relative to the current folder, or by its folder's name.
- **A held store lock names its holder with no absolute path.** The lock recorded the command line
  as run (`/…/node_modules/pxsig/pxsig.mjs manifest`), and the "… holds the store" message printed
  it whole. A lock now records the command's name (`pxsig manifest`, `pxsig check --update`, `pxsig
  serve`), without its arguments, and one written by an earlier version that holds a path is named
  by its holder instead. The message names a store outside the workspace by its folder's name, and
  another machine's lock as "on another machine", without its host name.
- **"Reason not kept" and `reports-not-ignored` name a store outside the workspace by its
  folder's name.** They gave its path relative to the workspace (`../../…`), which can name the
  user, and the server sends the line in its answer to a reject.
