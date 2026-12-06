### Behaviour changes

- **The dashboard's record repair opens in Review Stories, and re-checks what it repaired.** While
  `pxsig doctor` reports `baseline-pair-mismatch`, the coverage banner's button on a served page
  now reads "Review records to repair". It opens Review Stories on a new "Records to repair"
  filter: each eligible entry with a check row is a card that opens the inspector (next and
  previous through them), and the counts, "Repair `<n>` records" and Cancel sit above them. Before,
  the list opened inside the banner with the confirm below every entry. The repair writes the
  eligible entries on screen only; a search or a mode that hides some names how many it leaves.
  The repaired entries are then queued for a re-check (writes no baseline), so their verdicts
  follow the new records; the result line ends `re-checking <n> entries`, and the plan is read
  again once the server's data changes ([cli.md](../docs/cli.md#record-repairs)).
  To update: a script that clicks "Repair baseline records" clicks "Review records to repair",
  then "Repair `<n>` records"; nothing else to do.
