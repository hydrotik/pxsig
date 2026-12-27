### Fixed

- **`pxsig dashboard check` no longer reports contract 1.0.0 for a build without a
  `pxsig-build.json`.** For such a build (the prebuilt dashboard among them), when no adapter was
  named by `--ui`, `PXSIG_UI_ADAPTER` or `dashboard.ui`, the report gave the adapter's contract as
  1.0.0 (status `older-minor`). It now reads the contract of the built-in adapter pxsig picks by
  default.
