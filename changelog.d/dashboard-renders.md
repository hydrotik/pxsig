### Changed

- **The dashboard's Review list and inspector do less work.** A check run's progress no longer
  renders every Review card, and a decision applied in place renders only the card it decides (one
  that needs a refetch is fresh data, which still renders every card). The placeholder card of a
  NEW entry not rendered yet stays the same across a decision, so a re-check queued on it stays
  shown as queued. On the dashboard's render-test project (`test/renders.test.mjs`, 49 cards
  listed), a run's start, four progress events and a decision render 1, 0 and 1 card, where every
  listed card rendered on each event before (49, 196 and 49). The inspector's pixel analysis, run
  on each entry opened and each tolerance change, takes about a quarter of the time, with the
  same result: in headless Chromium, a median of 11 ms instead of 43 ms for a 1280x900 pair, and
  56 ms instead of 213 ms for 1560x4000. Lookups that grew with the size of the store
  (the inspector's list on fresh data, the Measure renders count, the grouping of the Review list)
  are linear.

### Fixed

- **A decision that leaves the list's entries as they were no longer collapses a Review list opened
  with Show more.** The list went back to its first page (96 cards) on every decision; it now keeps
  what is shown while it holds the same entries in the same order. Under a filter by status (Needs
  review, for example), the decision changes the entries, and the list still starts again at one
  page.
