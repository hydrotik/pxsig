### Breaking changes

- **A state name, a mode name in an entry id, or an action not of its form is an error.** A state
  name, or the name of a mode in an entry id (any mode but the default mode, and the default mode
  too in a width suite), that is not lower-case letters, digits and hyphens, and a state's `action`
  that pxsig does not perform (`hover`, `focus`, `click`, `rightclick`, `press`), were a warning in
  0.7.8. `pxsig manifest` now stops at such a name, naming each with its story, and writes nothing
  (exit 2). Where a story is registered on its own (`pxsig doctor --repair --apply`, `pxsig check`
  given a name the manifest does not have, the server's check), that story is left out with why and
  the others are registered. `pxsig doctor` reports a manifest that still holds such a name as
  `name-invalid` at error severity (exit 2), and `integrity.severity` cannot lower it
  ([docs/decisions.md](../docs/decisions.md#names-in-entry-ids-are-checked-a-warning-first-then-an-error)).
  To update: rename such states and modes and fix such actions, then run `pxsig manifest`. A renamed
  state, or a renamed mode that is in entry ids, gives its entries new ids, which arrive NEW
  for a person to approve; `pxsig doctor` lists the old baselines as orphaned.

### Behaviour changes

- **Registering stories leaves out only a story whose `parameters.pxsig` is refused.** A value of
  the wrong type in one story's `parameters.pxsig` stopped the whole registration (a repair's
  register step, a check or the server registering named stories); that story is now left out with
  why, as a story whose parameters cannot be read already was, and the others are registered.
  To update: nothing to do.
