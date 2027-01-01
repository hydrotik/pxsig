### Behaviour changes

- **`pxsig dashboard check --compare` names screens by their screenshot name.** In the summary's
  "Compared with the earlier check" section, the changed, new and gone lines, and report.json's
  `compare.removed`, name a screen as its screenshot is named, `feature__place__theme`
  (`review.list__1__dark`), as report.json's `shot` does. The gone lines and `compare.removed`
  were `feature#place@theme`, the changed and new lines `` `feature` #place (theme) ``.
  To update: nothing to do, unless a script reads `compare.removed` or those summary lines: match
  the new form.
