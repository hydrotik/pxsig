### Behaviour changes

- **A store file pxsig cannot read is named from the current folder.** When the current folder
  holds `pxsig.workspace.json` and the file is inside it, the error names the file from there
  (`app/.pxsig/a11y.json`), so one project's file is told from another's. Otherwise it names the
  file's folder and the file (`.pxsig/a11y.json`), never an absolute path.

  To update: nothing to do (only the error's wording changes).
