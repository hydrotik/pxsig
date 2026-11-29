### Behaviour changes

- **The dashboard build is in `classic/`.** The prebuilt dashboard in the package and the output of
  `pxsig dashboard build` are one classic script in `classic/` (`classic/index.html`,
  `classic/assets/app.js`), which `pxsig serve` serves and `pxsig report` copies into a static
  report; the folder's top holds only the record (`BUILD.json`, or the `pxsig-build.json` stamp).
  The stamp lists the build's files, and `pxsig serve` serves the prebuilt dashboard, with a note
  naming the command, while a listed file is missing. Adapters are unchanged: no contract change.
  To update: run `pxsig dashboard build` again after upgrading; a build from an earlier pxsig is
  not served (as before, on any version change). A tool that reads the build's `assets/app.js`
  reads `classic/assets/app.js` instead.
