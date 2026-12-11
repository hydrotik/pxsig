# @pxsig/dashboard

The source of the pxsig dashboard: a React app that `pxsig serve` and `pxsig report` serve. This
package is private. Its build goes into the `pxsig` package, so users get the dashboard prebuilt.

## Building

The dashboard renders through a UI contract (`src/ui/`, see [its README](src/ui/README.md)): views
import components from `@ui`, and a UI adapter chosen at build time supplies them.

pxsig has one UI: the reference adapter, `hydrotik`, built on the author's design system,
`@hydrotik/design-system`, which is not published to npm. This repository's build uses it when no
adapter is named (scripts/dashboard-build.mjs; naming one is below): the build compiles the design system, its tokens and its theme
provider from a checkout of the monorepo that contains them, at the commit pinned in the root
`design-system.json`, which the build fetches into the git-ignored `target/design-system` when it
is missing or stale (`pnpm ds:fetch`). Name where to fetch it from once per clone:

```bash
git config pxsig.dsSource <git URL or local checkout of the design-system monorepo>
pnpm build:dashboard                      # hydrotik, at the pinned commit (fetched first)
PXSIG_DS_SOURCE=<design-system checkout> pnpm build:dashboard   # hydrotik, from that checkout as it is
PXSIG_UI_ADAPTER=plain pnpm build:dashboard   # another adapter, by name or path, on purpose
```

With no source and no fetched checkout the build fails and says how to fix it; it never falls back
to `plain`. `PXSIG_DS_SOURCE` set to something that is not a folder (a git URL) is used as the
fetch's source instead. Bumping the pin is a reviewed commit to `design-system.json`
([CONTRIBUTING.md](../../CONTRIBUTING.md#the-design-system)).

The adapter order is `PXSIG_UI_ADAPTER`, then `dashboard.ui` in a `pxsig.config.json` in the folder
the command runs from, then this repository's default, `hydrotik`. `pxsig dashboard build` in a
consumer project keeps its own default (`build-config.mjs` `adapterSpec`): `hydrotik` when
`PXSIG_DS_SOURCE` is set, else the built-in `plain` adapter (semantic HTML and one stylesheet),
since the design system is not on npm.

The build writes one classic script to `classic/` in `packages/pxsig/dist/dashboard/` (or
`PXSIG_DASHBOARD_OUT`): `classic/index.html` and `classic/assets/app.js`, with the parts in
`src/lazy.ts` inline and one stylesheet. `pxsig serve` serves it, and `pxsig report` copies it into
a static report: a classic script also runs from disk, where module scripts are blocked. The top of
the folder holds only `BUILD.json`.

That folder is git-ignored and ships only in the published `pxsig` package. `pxsig dashboard build`
writes the same build for an adapter.

No file is minified, so the copy in the npm package can be read and audited as it ships.
`PXSIG_DASHBOARD_MINIFY=1` at build time minifies them (smaller, harder to read); the same variable
applies to `pxsig dashboard build`.

This repository's build and the flows tests compile `src/` with the React Compiler
(`react-compiler.mjs`, `babel-plugin-react-compiler`). Every component and hook must compile: a
bail-out (an eslint-disable of a React rule, a try/catch around a conditional value) fails the build
and `test/react-compiler.test.mjs`, naming the file, line and reason. Fix the cause rather than
suppress the rule. `pxsig dashboard build` in a consumer project does not use the compiler.

Without a build, `pxsig serve` still answers its API, and `/report/` answers 404 with "the
dashboard is not built". Changes to the data the dashboard reads (`packages/pxsig/src/report.mjs`)
and to the server can be developed and tested without it.

From a clone without the design system, the plain example adapter in
[examples/custom-ui](../../examples/custom-ui/README.md) builds the whole dashboard (run from the
repository root):

```bash
PXSIG_UI_ADAPTER="$PWD/examples/custom-ui/pxsig-ui" pnpm --filter @pxsig/dashboard build
```

## Sample data and screens

`fixtures/scenarios.mjs` holds the sample report data: named scenarios (`clean`, `changed`,
`first-approval`, `errors`, `a11y`, `flaky`, `stale`, `empty`, `several-projects`, `real-shaped` (a
design system's long ids and setup warnings), the `react-…` states, `text`, `masks` and more;
`scenarioNames()` lists them all), and the server states `loading`, `load-error`, `offline`,
`static` and `read-only`, which use the `clean` data. The browser tests (`test/flows.test.mjs`) and
`pxsig dashboard check` both use it. Each feature in `src/ui/features.ts` lists the screens the
check renders; `node scripts/ui.mjs docs` writes them to `fixtures/screens.json`, which ships in
the `pxsig` package (Node cannot strip types from a `.ts` file under `node_modules`).

## Copy

Every user-facing string is in `src/copy/en.json`, keyed by view (`overview.items.changed`,
`inspector.review.approve`, …). Views read it with `t(key, vars)` for text and `tx(key, vars)` when
a placeholder holds a React node, such as a command in `<code>`; both are in `src/copy/index.tsx`.

- Placeholders are `{name}`. Numbers passed in are formatted for the locale.
- A message with a count can have plural forms, `{ "one": "…", "other": "…" }`, picked with
  `Intl.PluralRules`.
- Keys are typed from `en.json`: a key that does not exist fails the type check.
- Coverage statuses (`coverage.codes.<code>`) have a title and a help line; an unknown code shows
  as itself.

Style: sentence case, the state first and then the action, no questions, no second person, no
evaluative adjectives. Explanations belong in the Help section, not on working screens.

A translation is a sibling file with the same keys (`fr.json`) added to `LOCALES` in
`src/copy/index.tsx`; the browser's language picks it, and a missing key falls back to English.
Text that comes from the server (per-entry issue reasons, repair results, gate reasons) is not in
these files and stays in English.

## Data

Served, the app reads `/__pxsig/data?project=<name>` and listens to `/__pxsig/events`. A static
report inlines the same data in `index.html`. See [docs/server.md](../../docs/server.md).

## Baselines

The dashboard's own screens have baselines here, in `.pxsig/` (the `pxsig` project,
`pxsig.config.json`), and the plain adapter's in `plain/.pxsig/`: see
[docs/releasing.md](../../docs/releasing.md#pxsigs-own-baselines).
`pnpm screens:check` checks them in pxsig's container (`--project plain` the plain ones), as the
`screens` workflow does;
`pxsig serve` in this folder reviews them.

MIT. Copyright (c) 2026 Hydrotik LLC.
