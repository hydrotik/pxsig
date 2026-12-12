### Behaviour changes

- **Storybook's sidebar shows a story with no baseline as new, one blocked by masks as an error, and
  each story as its worst entry.** `GET /__pxsig/status` gave an entry with no baseline yet the
  state `changed`; it now gives `new`, a verdict state the addon already knew (a warning dot). A
  story whose worst entry has no baseline yet is `new`. An entry that is `changed` with masks no
  approval passes (over half the capture together, a mask on the story root covering 95% or more of
  the capture, or a mask failing a mask check) now carries `blocked: true`, and so does its story;
  the addon draws its dot as an error (a `new` entry is not compared, so it is never marked blocked;
  the same masks stop its first baseline from being written when it is approved). A story's status
  is now its worst entry's whatever their order (`error`, then `rejected`, `changed`, `new`,
  `flaky`, `drift`, `approved`, `pass`, `skipped`): `rejected` and `changed` ranked alike and the
  first one listed won, so a rejected entry after a changed one (or one with no baseline) was hidden
  behind a warning dot. The tooltip says `new, no baseline yet` and
  `blocked by masks, no approval passes` ([storybook.md](../docs/storybook.md#sidebar-statuses)).
  To update: nothing to do with the addon of the same release. A client of `/__pxsig/status` now
  sees `new` for entries and stories without a baseline (where it read `changed`); `rejected` for a
  story where it read `changed`; `skipped` for a story whose entries a check without the server all
  left out, none with a review decision (where it read `pass`), which the addon draws as Storybook's
  pending mark, a pulsing grey dot, where it drew a green check, with the tooltip
  `pxsig: not checked by the last check`; and `blocked: true` on entries and stories.

### Fixed

- **A story none of whose entries the last check covered no longer shows as passing.** An entry that
  a `pxsig check` run without the server left out (`--since`, `--changed` or `--only`) is carried
  forward as `skipped`, and keeps its review decision, which wins where there is one; a story every
  one of whose entries was left out read `pass`, a green dot. With no decision on any of them, it
  now reads `skipped`, which the addon shows as a pulsing grey dot (Storybook's pending mark) with
  the tooltip `pxsig: not checked by the last check`; a story with some checked entries reads its
  worst checked entry. A check in the server leaves the other entries' verdicts as they were
  ([storybook.md](../docs/storybook.md#sidebar-statuses)).
