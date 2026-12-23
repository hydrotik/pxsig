### Behaviour changes

- **`summary.md` escapes Markdown and HTML in story text.** In reasons, errors, modes and the other
  names it writes as text, `&`, `<` and `>` are written as `&amp;`, `&lt;` and `&gt;`, and `\`,
  backticks, `|`, `[`, `]`, `*`, `_` and `~` get a backslash before them. Ids and paths in inline
  code get a fence longer than any backticks in them, and the id in a `#inspect=` link is
  URL-encoded.
  The engine's own reasons (`ssim 0.9 < min 0.99`) render as before; backticks, emphasis and
  links in story text now show as written.
  To update: nothing to do, unless a script matches the raw `summary.md` text; match the escaped
  form there.

### Fixed

- **The engine's gallery (`index.html` in `--out-dir`) links to the diff pages in its folder.** It
  linked to the entry id with every character but letters, digits and `-` turned into `-`, while
  the pages are named after the baseline file, so the link was broken for any entry with a state
  (`__`) or a mode (`@`). It now links to `<stem>.diff.html`, URL-encoded, and an entry gets no link
  when there is no `<stem>.diff.html` in the folder.

### Security

- **The engine's diff pages, gallery and `summary.md` escape story text.** Entry ids, baseline file
  names, notes, modes and metric names are now written as text, not markup, and file names in
  links and image sources are URL-encoded. Nothing to do.
