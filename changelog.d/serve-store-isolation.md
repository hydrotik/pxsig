### Breaking changes

- **`pxsig serve` refuses a GET from another site.** A GET (and `status`, `events`, `projects` by
  any method) whose `Sec-Fetch-Site` is not `same-origin` or `none`, or whose `Origin` is not the
  server's own, is now 403, so a page on another site cannot start work on the server. A project's
  Storybook still reads `/__pxsig/status` and `/__pxsig/events`.
  To update: nothing to do for the dashboard, the Storybook addon, the CLI or the MCP, which send
  no such request. A link to the server's API on another site now opens a 403: type or paste the
  URL instead.

### Behaviour changes

- **A POST to an unknown action is 404 before its body is read.** It was checked like a
  decision's id (400 "bad id", 409 on a read-only server) and then 404. Only the decisions reach
  the decision handler, so every action it handles is behind the person check.
  To update: nothing to do; no pxsig client posts an unknown action.

### Security

- **`pxsig serve` sandboxes a project's store files.** Every file served under `/p/<project>/`
  (renders, diffs, the engine's diff pages) carries `Content-Security-Policy: sandbox;
  default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'`, so a store file gets an
  opaque origin and runs no script. The policy allows the images and inline styles diff pages use.
  Nothing to do.
- **A `.psig` header length is bounded by the file.** `readHeader` (`pxsig/psig`) reads a header
  only when its length fits in the file and is at most 16 MiB; any other reads as not a `.psig`
  (`null`). Nothing to do.
- **An oversized request body is answered 413.** A body over 10^6 bytes now gets 413 "request body
  too large" instead of a reset connection and a pending request. A body is decoded once it has
  all arrived, so a character split across two packets is no longer replaced with U+FFFD. Nothing
  to do.

### Fixed

- **The static report inlines its data as is when a string holds `$'`, `` $` `` or `$&`.**
  `pxsig report` inlined the data with a string replacement, which read those as patterns: `$'` or
  `` $` `` pasted part of the page into the data script, so the report opened with no data, and
  `$&` put the page's placeholder in its place. Nothing to do.
