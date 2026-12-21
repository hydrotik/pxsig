### Added

- **Widths: the responsive suite and its settings.** `capture.widths` (for example
  `[390, 768, 1280]`) lists the widths every story is captured at in a width suite; `pxsig check`
  without `--suite` does not change. A project with widths has the suite `responsive` built in:
  `pxsig manifest --suite responsive` writes one entry per story, state, mode and width, named
  `<story>[__<state>]@<mode>-<width>` (`button--primary@dark-390`), each with `width` and `group`;
  only the width changes, the height stays. A suite's `widths` (`true` or its own list) makes any
  suite a width suite, in the default mode unless its `modes` names others (`"all"`: every mode).
  A story's `parameters.pxsig.widths` replaces the list (`false` leaves it out) and its
  `widthModes` replaces the suite's modes. `responsive.defaultWidth` and
  `responsive.reviewEveryWidth` are checked when the config loads, for the width-group review to
  come. A bad width list, a `defaultWidth` not in it, or a width whose id would be a mode's
  (`dark-390`) is a setup error naming the key
  ([configuration](../docs/configuration.md#responsive)).
- **A story's widths render on one page.** A width suite renders a story file at every width on one
  page, resized in place, instead of opening a browser context per width; each story is mounted
  afresh at each width ([configuration](../docs/configuration.md#responsive)).

### Fixed

- **React render counts after an unmount.** With `react.renders` on, a commit in which Storybook
  unmounts a story and leaves nothing rendered is no longer counted in `mount.commits`: the previous
  story's unmount after a story switch, and the unmount before a story is rendered once more after a
  page load.
