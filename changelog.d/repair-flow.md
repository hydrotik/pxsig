### Behaviour changes

- **The dashboard's record repair opens in Review Stories, and re-checks what it repaired.** While
  `pxsig doctor` reports `baseline-pair-mismatch`, the coverage banner's button now reads "Review
  records to repair". It opens Review Stories on a new "Records to repair" filter: the eligible
  entries are cards that open the inspector (next and previous through them), and the count,
  "Repair <n> records" and Cancel sit above them. Before, the list opened inside the banner with
  the confirm below every entry. After a repair, the repaired entries are queued for a re-check
  (writes no baseline), so their verdicts follow the new records; the result line ends
  `re-checking <n> entries` ([cli.md](../docs/cli.md#record-repairs)).
  To update: nothing to do; a script that drives the dashboard by the button's old name, "Repair
  baseline records", looks for "Review records to repair".
