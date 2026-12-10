### Behaviour changes

- **State names, mode names and actions are checked: a warning for now.** A state name, or the name
  of a mode in an entry id (any mode an entry uses but the default mode, which is never in an id),
  that is not lower-case letters, digits and hyphens makes entry ids that `pxsig_entry`,
  `pxsig_review` and rejection packets refuse, and a state's `action` other than `hover`, `focus`,
  `click`, `rightclick` or `press` captured the state with no interaction, without a word. `pxsig
  manifest` now prints a warning line for each (in `warnings` with `--json`) and still writes the
  manifest, and `pxsig doctor` reports them as the new setup problem `name-invalid` (warn;
  `integrity.severity` overrides it)
  ([configuration.md](../docs/configuration.md#story-parameters)). These become an error in 0.8.0
  ([decisions.md](../docs/decisions.md#names-in-entry-ids-are-checked-a-warning-first-then-an-error)).
  To update: rename such states and modes, and fix such actions, before 0.8.0. A renamed state, or a
  renamed mode other than the default mode, gives its entries new ids, which arrive NEW for a person
  to approve; the old baselines are left without an entry, and `pxsig doctor` lists them as
  orphaned.
