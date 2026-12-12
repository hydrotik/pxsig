### Fixed

- **`approve apply` says "Reason not kept" only while it is so.** It printed the line, and
  `Reason: not kept (reports/ is not git-ignored)`, for every plan without a reason, also once
  `reports/` was git-ignored. Now, while `reports/` is ignored, it prints neither and shows such a
  plan as `Reason: none in the plan (not kept when it was made)`. `approve plan` and `approve apply`
  name a git error, when git could not say whether `reports/` is ignored, instead of "not
  git-ignored".
