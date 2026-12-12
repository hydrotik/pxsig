### Breaking changes

- **The server refuses to approve an entry that passes.** `POST /__pxsig/approve` on an entry
  whose last check passed, with no change and not new, now answers 409 `<id> passes: nothing to
  approve`, and writes nothing. Before, it wrote the entry's latest render over its baseline: the
  dashboard's A key did this on a passing entry whose Approve button was disabled. `pxsig approve
  plan` already refused such an entry.
  To update: nothing to do in the dashboard. A script that approved a passing entry to refresh its
  baseline runs `pxsig check --update` for it instead; a baseline no person approved is cleared
  with Mark reviewed.

### Fixed

- **The inspector's A and R keys do only what their buttons allow.** A approved a passing,
  unchanged entry whose Approve button was disabled, writing its latest render over the baseline,
  and R rejected an entry with nothing to decide. Both keys now follow the buttons' rules
  (`inspector/decision-rules.ts`), in accessibility sessions too, and do nothing without the
  dashboard link, where the buttons are disabled.
