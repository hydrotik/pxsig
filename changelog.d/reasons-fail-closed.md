### Security

- **A git error no longer lets a reason into a folder git may commit.** A reason given with a
  decision, a rejection's note and a rejection packet are kept only when the store's `reports/` is
  git-ignored. Any answer from `git check-ignore` other than "not ignored" counted as ignored, so
  inside a repository a git error (exit 128: "dubious ownership", a broken index) or git that did
  not start let them be written into `reports/` even when it was not ignored. Now only "ignored"
  (exit 0) keeps them, and so does a store in no git repository (git says so, asked in the C locale
  so its words are the same in any language, and no `.git` file or `.git` folder with a `HEAD` is
  above the store), as before; any other answer keeps none. The "not kept" line and the
  `reports-not-ignored` warning in `pxsig doctor` then say git could not tell, and why
  ([decisions.md](../docs/decisions.md#reasons-stay-on-the-machine)).
