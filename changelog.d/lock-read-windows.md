### Fixed

- **On Windows, reading or creating the store lock's files tries again while another process
  replaces or removes them.** When several pxsig processes raced to take over a stale store lock,
  one of them could stop with `EPERM: operation not permitted, open '…\reports\.lock.claim-…'`:
  Windows can refuse to open a file while another process renames over it or deletes it. Reading
  the lock or a claim, and creating one where a hard link was refused, now try again up to four
  times (50 to 200 ms apart) on EPERM, EBUSY or EACCES; a refusal that lasts is still reported as
  before.
