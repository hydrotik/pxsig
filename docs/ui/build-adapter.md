# Building a UI adapter

Instructions for building the pxsig dashboard on your own design system. They are written to be
followed step by step, by a person or by a coding agent. Follow them in order, answer the mapping
questions for each component from your design system's documentation, and check each acceptance
criterion before moving on.

The dashboard renders through a contract of 48 neutral components. An adapter is one module that
implements them on your design system. Nothing in the dashboard's views changes; the adapter is
chosen once, at build time.

## Before you start

Read, in `node_modules/pxsig/` (in a clone of pxsig, `dashboard/` is `packages/dashboard/`, and
`docs/` is at the clone's root):

| File                                  | What it gives you                                                                                                                                                                                                                         |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dashboard/src/ui/contract.ts`        | Every component's props, as TypeScript (the interfaces are in `contract/props.ts`, re-exported from here), the 11 contract rules and the 4 region rules. The source of truth: where this page and the contract differ, the contract wins. |
| `dashboard/src/ui/tokens.ts`          | The neutral theme tokens your adapter must map.                                                                                                                                                                                           |
| `docs/ui/features.md`                 | Every dashboard feature and the components it renders: what your components will be used for.                                                                                                                                             |
| `dashboard/src/ui/adapters/hydrotik/` | The reference adapter: a worked mapping onto a real design system.                                                                                                                                                                        |
| `dashboard/src/ui/adapters/plain/`    | The plain adapter: semantic HTML and one stylesheet, the shape an adapter starts from. The default build when nothing names an adapter.                                                                                                   |
| `dashboard/src/ui/fallbacks.tsx`      | What each optional component looks like when you leave it out.                                                                                                                                                                            |
| `docs/ui/catalog/`                    | The reference design system's components: what each does, which ones the reference adapter uses, and the equivalent in 11 other design systems. A starting point for the mapping questions below ([README](catalog/README.md)).           |

The types are importable: `import type * as C from 'pxsig/dashboard'`. That export is types only:
loading it at run time throws.

## The shortest path

In the project that holds `pxsig.config.json`:

```bash
pnpm add -D pxsig vite @vitejs/plugin-react @vanilla-extract/vite-plugin react react-dom
mkdir pxsig-ui      # the adapter: index.tsx (+ conformance.json), as below
```

```json
{ "dashboard": { "ui": "./pxsig-ui" } }
```

```bash
pxsig dashboard gaps    # what the adapter covers so far
pxsig dashboard build   # writes node_modules/.cache/pxsig/dashboard
pxsig serve             # serves that build
```

Which adapter a build uses, first match wins: `--ui`, then `PXSIG_UI_ADAPTER`, then `dashboard.ui`
in `pxsig.config.json`, then `hydrotik` when `PXSIG_DS_SOURCE` is set (the reference look, compiled
from the local checkout of its design system that `PXSIG_DS_SOURCE` names, its dependencies
installed), then `plain`. A bare name (`plain`, `hydrotik`) is a built-in
adapter; anything else is a path. The build prints the adapter and the rule that picked it.

`pxsig serve` uses the build while it is newer than every file in the adapter's folder and was made
by the same pxsig version. Otherwise it serves the prebuilt dashboard and prints one line with the
command to run; it never builds by itself. `PXSIG_DASHBOARD_DIR` overrides both, for a build made
by the same pxsig version (`pxsig dashboard build --out <folder>`). A dashboard supports only the
pxsig version that built it: after upgrading pxsig, run `pxsig dashboard build` again. A build from
another version, or one that records none, is not served, and `pxsig doctor` reports it
(`dashboard-stale`). Run from a git checkout of pxsig, a build that records a commit is also out of
date when the paths that feed the build differ between that commit and the checkout's HEAD, or its
uncommitted changes (by fingerprint) are not the checkout's, with the same note and finding; a
commit that changes none of them leaves the build current; a build from an installed pxsig records none and is compared by version only.

## An adapter is not a project

A project is a package under test: its own stories, its own store, and an entry in `projects` in
`pxsig.workspace.json` (`docs/monorepo.md`). An adapter has none of these. It is source code that
`pxsig dashboard build` compiles into the dashboard; nothing reviews it.

- **No config of its own.** The adapter's folder has no `pxsig.config.json`, and
  `pxsig.workspace.json` has no `projects` entry for it. Registered as a project, it shows in the
  project picker with no entries. `pxsig doctor` reports a project with no stories as
  `project-empty`, and an adapter registered as a project is the usual cause. In a workspace,
  `pxsig doctor` reports a `pxsig.config.json` that no entry lists as `project-unlisted`; in an
  adapter's folder, the fix is to delete that file.
- **Where it lives.** Usually a folder inside the project whose dashboard it builds (`pxsig-ui/`).
  Any folder a relative path reaches also works, a package of its own in a monorepo among them; it
  is still not a project.
- **The one registration.** `dashboard.ui` in that project's `pxsig.config.json`: a path relative
  to the project's folder, or a built-in adapter's name. `pxsig.workspace.json` has no adapter
  setting. `--ui` and `PXSIG_UI_ADAPTER` override `dashboard.ui` for one build.

How the dashboard finds and loads it:

1. `pxsig dashboard build`, run in the project's folder, reads `dashboard.ui` from the
   `pxsig.config.json` in that folder only: it does not look in parent folders or in
   `pxsig.workspace.json`. A path to a folder loads its `index.tsx` (or `index.ts`, `index.jsx`,
   `index.js`); `conformance.json` and `vite.mjs` are read from the same folder. Vite and the
   other build tools resolve from the project's `node_modules` or a parent's. The build goes to
   `node_modules/.cache/pxsig/dashboard` in the project's folder, with a `pxsig-build.json` stamp:
   the pxsig version, the adapter (`adapter`: its file relative to the project folder, or a built-in
   adapter's name; this version never writes an absolute path, though a stamp an older pxsig wrote
   may hold one) and its name, the build time and, when pxsig runs from a
   git checkout of its source, that checkout's commit (`commit`), whether it had uncommitted changes
   under the paths that feed the build (`dirty`) and their sha256 (`changes`). From an installed
   pxsig these are null: the build is the
   release its version names. The dashboard shows them on hover of "pxsig" and at the end of Help.
2. `pxsig serve` reads `dashboard.ui` from each project it serves and serves the build in the
   folder of the first one (in the order of `projects`) that names an adapter, while that build is
   current. When projects name different adapters, it serves the prebuilt dashboard and prints a
   note; `PXSIG_DASHBOARD_DIR` then names the build to serve.

A worked example, a monorepo with one project and its adapter:

```text
pxsig.workspace.json        { "version": 1, "projects": { "ui": "packages/ui" } }
packages/ui/                the project: stories, store (.pxsig/)
  pxsig.config.json         { "dashboard": { "ui": "./pxsig-ui" } }   <- the one registration
  pxsig-ui/                 the adapter: no pxsig.config.json, no projects entry
    index.tsx               exports name, tokens and the contract's components
    conformance.json        { "adapter": "acme-ui", "contract": "1.11.0", "components": { … } }
    vite.mjs                optional: aliases and folders the design system's build needs
```

Then, in `packages/ui/`: `pxsig dashboard gaps`, `pxsig dashboard build`, and `pxsig serve` from
anywhere in the workspace.

## Set up

1. Create a folder in your project, for example `pxsig-ui/`, with an `index.tsx`.
2. Name it in the project's `pxsig.config.json`: `{ "dashboard": { "ui": "./pxsig-ui" } }`.
3. Install the build's tools as devDependencies: `vite`, `@vitejs/plugin-react`,
   `@vanilla-extract/vite-plugin`, `react`, `react-dom`. Vite 6 and 8 are tested (the
   `examples/custom-ui` build runs on Vite 6, pxsig's own dashboard build on Vite 8); Vite 7 is not
   tested. Use the `@vitejs/plugin-react` major that supports your Vite (6 for Vite 8). Vite 8 needs
   Node.js 20.19+ or 22.12+.
4. The module's named exports are:
   - `name`: a short name for reports.
   - `tokens`: a `TokenMap`, a CSS value for every token (see [Tokens](#tokens)).
   - the components, each a React component taking the contract's props.
5. Beside it, `conformance.json` says how fully you cover each component:

   ```json
   {
     "adapter": "acme",
     "contract": "1.11.0",
     "components": { "Button": { "status": "full", "note": "Acme Button" } }
   }
   ```

   Status is `full` (your design system's component, all behaviour), `partial` (some behaviour
   missing: say which in the note), `bespoke` (built for the adapter from primitives) or `missing`.
   `contract` is the UI contract version you wrote the adapter for (see
   [The contract version](#the-contract-version)); without it, 1.0.0. A component may also list the
   design-system stories it is drawn like (`parity`, see [Source parity](#source-parity)).
   `topBar` declares the top bar's adapter rules, one by one ([Top bar](#top-bar)).

6. Optional: a `vite.mjs` whose default export returns build settings your design system needs:
   `{ alias: { name: path }, allow: [folders], optimizeDepsExclude: [names], classPrefixes: { folder: prefix } }`.
   `classPrefixes` starts every class the vanilla-extract stylesheets in that folder define with
   the prefix, so a rule can select the design system's elements and nothing else: the reference
   adapter gives them its design system's base styles that way (`base.css.ts`, hydrotik's scoped
   base stylesheet on its `ds-` classes), because the dashboard does not load that design system's
   global stylesheet.

Run `pxsig dashboard gaps` at any point: it lists what is missing, partial and bespoke, and the
dashboard files each one affects.

## The contract version

The contract has its own version (`CONTRACT_VERSION` in `contract.ts`), separate from pxsig's, and
[contract-changes.md](contract-changes.md) lists what each version changed. Record the one you wrote
the adapter for in `conformance.json`. When pxsig moves on:

- **A newer minor version** (1.0 → 1.1) only adds: an optional component or prop with a fallback, a
  token or icon with a default. The adapter keeps building; `pxsig dashboard gaps` and `pxsig
  dashboard build` name the components, tokens and icons added since the adapter's version (not new
  props: [contract-changes.md](contract-changes.md) lists those), which render their fallback or
  default until you map them. Map them, then raise `contract`.
- **A newer major version** (1.x → 2.0) can remove or change something the adapter relies on.
  `gaps` reports a problem and `build` refuses, printing that version's migration notes, so there
  is no new build of the adapter for `pxsig serve` to serve (a build is served only by the pxsig
  version that made it): it serves the prebuilt dashboard. Follow the notes, then set `contract` to
  the new version.
- **An adapter newer than pxsig** builds; parts newer than pxsig's contract are unused.

## Contract rules

1. **Emphasis and tone are separate props.** `emphasis` is how loud (`solid`, `outline`, `ghost`,
   `subtle`); `tone` is the state, from one vocabulary everywhere: `neutral | info | success |
   warning | danger`. Map each pair to your nearest variant; never invent a colour.
2. **The dashboard owns its domain.** Verdicts (pass, changed, new…) and coverage codes reach you
   as a tone, an icon name and a label. Do not interpret them.
3. **Size is a hint.** `sm` or `md`. Density is set once, by your provider. A control inside a
   `Toolbar` with no `size` takes the toolbar's size.
4. **Compound parts are prefixed exports** (`Card`, `CardHeader`, …). If your design system has one
   component with props or slots instead, collapse the parts inside your adapter.
5. **Value callbacks, controlled inputs, data-driven choices.** `onValueChange(value)`, never an
   event; `value` is always controlled; choices come as `options`.
6. **Neutral table columns.** `DataTable` takes `{ id, header, field, cell, align, width }`; translate
   to your grid's column type inside the adapter.
7. **Theme mode is the runtime's.** Your `UiProvider` receives `mode` and applies it; it never
   stores or changes it.
8. **Icons are a closed set of names.** Map each to a glyph of your icon set.
9. **High-level charts.** `Chart` with `kind="bar" | "line"`, and `Heatmap` for shares on one
   sequential scale. Without a chart library, leave them out: the fallbacks show the numbers as a
   table and as plain tiles.
10. **Every token is required.** A design system without a group (motion, letter-spacing) maps it to
    a literal value.
11. **Links take `render`** for router integration.

Every component that takes `className` must put it on its root element: the dashboard positions
those components with its own classes.

## Region rules

The layout each region keeps, whatever your design system looks like. Your adapter maps tones,
sizes and words onto its components; it does not change these. They are in `contract.ts` as R1 to
R4.

| Region                                  | Rule                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Top bar (`TopNav`, `NavList`, `NavEnd`) | **R1** One line at every width: the mark, the links and the pinned controls. Links that do not fit move into an overflow menu; a `keep` link stays in the bar. The responsive rules, and what the adapter's three components must do for them, are [Top bar](#top-bar).                                                                                                                                       |
| Toolbar (`Toolbar` and its parts)       | **R1** The controls on one line at the dashboard's working width (1280 CSS px). **R2** One height for every control on that line: a control with no `size` takes the toolbar's (every toolbar the dashboard draws is `sm`).                                                                                                                                                                                   |
| A row of actions (a card's buttons)     | **R1** One line at 1280 CSS px. **R2** One height on that line.                                                                                                                                                                                                                                                                                                                                               |
| Table (`DataTable`)                     | **R2** A cell's actions are the small size (`sm`, the dashboard passes it), the same height as a toolbar's controls, and one height in the table. **R3** Column headers in the case of `header`.                                                                                                                                                                                                              |
| Headings and labels                     | **R3** `CardTitle`, `DialogTitle`, column headers, `NavLink`, `Button`, `Badge`, `StatusBadge` and field labels are drawn in the case of the text passed: no `text-transform` (badges excepted, below), no re-casing. The words come from pxsig's copy.                                                                                                                                                       |
| Top bar counts (`NavLink` `count`)      | **R4** `countTone` colours the count's digits (`info`: the accent; `neutral`: the text colour); its pill stays neutral.                                                                                                                                                                                                                                                                                       |
| Stat cards (`StatGroup`)                | **R3** An item's label is a micro label in capitals: a casing the contract sets, the same in every adapter. **R4** A tone colours the item's value; its label, background and borders stay neutral. Since 1.8.0, it may also draw a start edge in that tone's own colour only, the value still in it.                                                                                                         |
| Badges (`Badge`)                        | **R3** May be drawn in tracked micro caps (`text-transform: uppercase`), the contract's second casing; the text passed stays as it is. **R4** Either a tone colours the text, the wash (`subtle`), border (`outline`) and fill (`solid`) staying neutral; or, as your design system draws its badges, it colours the wash, border and dot, in that tone's own colour only, with the text at AA (4.5:1) on it. |
| Status badges (`StatusBadge`)           | **R3** May be drawn in micro caps, as a `Badge`. **R4** A tone colours the glyph; the label stays in the text colour, with no wash or border.                                                                                                                                                                                                                                                                 |

R4 is how the plain adapter (`adapters/plain/`) draws tones: compare yours with it. The reference
adapter (`adapters/hydrotik/`) takes both exceptions: its `success`, `warning` and `danger`
badges are its design system's tinted variants, and its stat cards in those tones have its design
system's 2px accent edge beside the coloured value.

## Top bar

The top bar is one line at every width (R1), from 1440 CSS px down to 390. Every section is
reachable and nothing is covered or clipped down to **640px**, the narrowest width the dashboard
fully supports; below it, down to 390px, the bar stays one line with no sideways scroll. The end
controls go compact when the bar runs out of room for them, as measured (below), not at a fixed
width. The dashboard decides what its own parts show by measuring the bar; the
adapter's `NavList` decides which links fit. Together they keep these rules.

### What shows at a width

As the bar narrows, in this order (and the reverse as it widens):

1. The end details go, one at a time: the last check, the modes tag, then the review status beside
   the review button. The last check shows whenever every link fits beside it; while it is hidden,
   the connection badge's hint and accessible name carry it ("Live · last check …").
2. The workspace label is capped at 24ch (always below a 1024px bar), its full name in its `title`
   and in the heading's accessible name. The mark (`pxsig`) never truncates.
3. The section links move into More, the last first, never the `keep` link (Help).
4. The workspace label truncates further, with an ellipsis, down to a few characters.
5. The end controls go compact, one at a time: the project picker narrows (its value truncates),
   the review button takes its short label, the connection becomes its dot and the review status
   its glyph (their words in their accessible names and `title`s), and the end group's gaps
   tighten.

A wider bar never shows fewer links or end controls than a narrower one, and the bar at a width is
the same whether it got there by narrowing or by widening. These are measured, not breakpoints:
the dashboard compares the room the bar has with the natural widths of what it holds (a
`ResizeObserver` on the bar, its list, its end group and the brand, and again when the list's items
change or fonts load), and writes what shows on the bar's root as `data-collapse` and
`data-compact`. A different design system's padding, fonts or counts change the widths, never the
order.

### More

- More holds only section links: the ones the bar does not show, in the bar's order, each section
  exactly once across the bar and the menu. No other text in the menu.
- It sits right after the last link shown, before the kept link, and exists only while it holds a
  link. When the current section is in it, the trigger is marked current (`aria-current`,
  `data-current` or `data-active` with a visible marker).
- The trigger is a `button` with `aria-haspopup="menu"` and `aria-expanded`. Whether it draws an
  icon or text is the adapter's choice; its accessible name is `NavList`'s `moreLabel` (since 1.7.0,
  from pxsig's copy: "More sections"), and the menu takes the same name.
- Keyboard: Enter, Space and ArrowDown open it on the first item, ArrowUp on the last; the arrows
  wrap; Home and End go to the first and last item; Escape closes it and returns focus to the
  trigger; Tab closes it; choosing an item goes to its section and closes it.

### What the adapter must do

- **`TopNav` puts `className` on the bar's root**, with the brand, the `NavList` and the `NavEnd`
  side by side in it, in that order. The dashboard marks that root `pxsig-ui-TopNav` and measures
  the bar from it; an adapter that drops `className` breaks the check (`top-bar`).
- **Every label is one line box**: each link, the More trigger, every button, badge and the
  select's value. Links and the trigger are `white-space: nowrap` and `flex-shrink: 0`.
- **`NavList` measures the links at their natural width** (each shown for the measure, as the plain
  adapter's `nav.tsx` does) and measures again when the list resizes, when fonts load
  (`document.fonts` `loadingdone`), and when a label or a count changes. A link in More is measured
  as it would be in the bar.
- **The list takes the bar's free width**, `flex: 1 1 0`, never less than More and the kept link
  side by side (`min-inline-size`), and clips what does not fit (`overflow-x: clip`). A control it
  clips is never left in the tab order: a link that does not fit moves into More instead.
- **The More menu is not cut by the list's clipping**: draw it in a portal or fixed under the
  trigger. A portal into the nav itself (`position: fixed`) is fine: the bar's line is measured
  without the open menu.
- **`NavEnd` comes after the list**, one row that never wraps or shrinks. The dashboard decides
  which of its children show.
- **Declare it** in `conformance.json`, one key per rule, `true` or a note saying what the adapter
  does instead; `pxsig dashboard gaps` reports it:

  ```json
  "topBar": {
    "root": true,
    "oneLine": true,
    "measure": true,
    "list": true,
    "more": true,
    "keyboard": true,
    "moreLabel": true,
    "end": true
  }
  ```

`pxsig dashboard check` sweeps the bar over widths with the `top-bar` rule ([Verify](#verify)),
and fails on any break of the rules above.

## What a faithful adapter keeps

A summary of what the rules above and the component sections below already require; where they
differ from this list, they win.

- **The dashboard's words and numbers.** Labels, values and counts render as given; verdicts arrive
  as a tone, an icon and a label (rule 2, `StatGroup`).
- **The tone vocabulary.** Each tone and emphasis maps to the nearest variant; no new colour
  (rule 1).
- **One size per toolbar.** A control in a `Toolbar` with no `size` takes the toolbar's (rule 3);
  in a `ToolbarField`, labels share a top edge and controls a bottom edge.
- **A one-row top bar.** Links that do not fit move into an overflow menu; a `keep` link stays
  ([Top bar](#top-bar)).
- **One line, one size, per row.** A toolbar's controls and a card's actions on one line, at one
  height; a table's actions at the small size (R1, R2).
- **The copy's casing.** Headers, headings and labels in the case of the text passed; stat labels
  are capitals, and badges may be micro caps, by the contract (R3).
- **One way to show a tone.** The value, the text, the count or the glyph takes the tone's colour;
  borders, edges and washes stay neutral (R4). A badge may instead take its tone's colour in its
  wash, border and dot, as your design system draws it, and a stat card may add a start edge in
  its value's tone. The adapter chooses the colours, not where they go.
- **`className` on the root element**, so the dashboard's own layout holds.
- **The runtime's theme mode**, with colours from variables that follow it (rule 7,
  [Tokens](#tokens)).
- **Each component's accessibility**, as its section states.

`pxsig dashboard check` measures part of this: the region rules (`one-line`, `size`, `casing`,
`tone`) and the top bar over widths (`top-bar`), which fail it, and the layout (`overflow`,
`clipped`, `controls`, `edge`, `overlap`) ([Verify](#verify)); the rest is read from its gallery.

## Build order

1. `tokens` and `UiProvider`. Build with only these and the required components stubbed: the
   dashboard's own layout (cards, story thumbnails, the image stage) should already look right in
   both themes.
2. Shell: `TopNav`, `NavList`, `NavLink`, `NavEnd`, `AppShell`, `AppMain`.
3. Core: `Button`, `IconButton`, `Card` and its parts, `Badge`, `StatusBadge`, `Icon`, `StatGroup`,
   `DataTable`.
4. Controls: `Dialog` and its parts first (the inspector), then `Select`, `SegmentedChoice`,
   `Toolbar` and its parts, `Slider`, `Switch`, `SearchField`, `TextField`, `Progress`, `KeyValueList`,
   `KeyValueItem`, `Alert` and its parts, `Link`, `CopyValue`, `Kbd`.
5. `Chart`, `Heatmap`.
6. The diff viewer's colours: [Styling the diff viewer](#styling-the-diff-viewer).
7. [Verify](#verify).

## Tokens

The dashboard's own stylesheets read `var(--pxsig-<group>-<name>)`; your `tokens` map gives each a
value. Point colours at your design system's CSS variables so they follow the theme mode; a
literal colour does not switch with it.

| Group                                       | Names                                                                                                                               | Used for                                                                                                             |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `color`                                     | `background`, `surface`, `surfaceRaised`, `border`, `text`, `textMuted`, `accent`, `focus`, `hover`, `success`, `warning`, `danger` | page, cards, the transparency checker, edges, text, links and selection, focus outlines, hover washes, verdict edges |
| `space`                                     | `0_5`, `1`, `1_5`, `2`, `2_5`, `3`, `4`, `5`, `6`, `8`, `12`                                                                        | gaps and padding; `1` is 0.25rem in the reference                                                                    |
| `radius`                                    | `sm`, `md`, `lg`                                                                                                                    | corners                                                                                                              |
| `font`                                      | `sans`, `mono`                                                                                                                      | families                                                                                                             |
| `fontSize`                                  | `3xs`, `2xs`, `xs`, `sm`, `lg`                                                                                                      | micro labels to section titles                                                                                       |
| `fontWeight`, `lineHeight`, `letterSpacing` | `semibold`, `relaxed`, `caps`                                                                                                       | headings, running text, tracked caps                                                                                 |
| `line`                                      | `emphasis`                                                                                                                          | the verdict edge on a card (3px in the reference, 2px in plain)                                                      |
| `motion`                                    | `fast`                                                                                                                              | hover colour changes (100ms in the reference)                                                                        |

Mapping questions: Which of your variables switch with the theme? Which of your surfaces is a
card and which a page? Is your accent accessible on both backgrounds?

Acceptance: a TypeScript check in your project, with `tokens` typed as `TokenMap` (from
`pxsig/dashboard`), reports no missing token (`pnpm ui:check` in pxsig checks only the reference
adapter's map); the dashboard's story cards, help drawings and image stage use your colours in both
themes.

## Components

Required components must be exported: `pxsig dashboard gaps` names each one missing as a problem
(exit 1), and a build without one still completes but the dashboard fails when its page loads,
naming them. Optional ones fall back to a plain rendering. Each section: purpose, props (see `contract.ts` for the types), behaviour,
accessibility, the questions to answer when mapping, and the acceptance check.

## Shell components

### `UiProvider`

- **Purpose**: the root of your design system: theme mode, density, fonts, and any context your
  components need (tooltips, portals, toasts).
- **Props**: `mode` (`light` | `dark`), `children`.
- **Behaviour**: apply `mode` whenever it changes, usually as a class or attribute on `<html>`.
  Load fonts here.
- **Accessibility**: set `color-scheme` to match the mode.
- **Mapping questions**: How does your design system switch theme? Does it need a provider for
  tooltips or portals? Where do its fonts load?
- **Acceptance**: the theme toggle in the top bar switches every component and the page background.
  Optional: the fallback sets `data-theme` and `color-scheme` on `<html>`.

### `AppShell`

- **Purpose**: the page frame: the top bar above a scrolling main region, filling the viewport.
- **Props**: `children` (a `TopNav`, then an `AppMain`).
- **Behaviour**: a column the height of the viewport; the main region scrolls, the bar does not.
- **Accessibility**: no landmark of its own.
- **Mapping questions**: Does your design system have an app frame or layout component?
- **Acceptance**: scrolling a long section keeps the top bar in place. Optional (fallback: a flex column).

### `AppMain`

- **Purpose**: the main region and the page's scroll container.
- **Props**: `ref` (to a `<main>`), `children`.
- **Behaviour**: render a `<main>` element and forward `ref` to it; the dashboard scrolls it to the
  top when the section changes.
- **Accessibility**: exactly one `<main>`.
- **Mapping questions**: Does your frame's content slot accept an element of your choice
  (`asChild`, `render`, `as`)?
- **Acceptance**: changing section starts at the top. Optional.

### `TopNav`

- **Purpose**: the top bar: the report's mark, the section links, the pinned controls.
- **Props**: `label` (the navigation landmark's name), `brand` (the mark: a heading and a tag),
  `className`, `children` (a `NavList`, then a `NavEnd`).
- **Behaviour**: one row at every width (R1), following [Top bar](#top-bar). Put `className` on
  the bar's root element, with `brand`, the `NavList` and the `NavEnd` side by side in it. When the
  links do not fit, the ones that do not fit move into an overflow menu. Without one, the bar
  wraps, which breaks R1. A design system with no overflow navbar can follow the plain adapter
  (`adapters/plain/nav.tsx`): it measures the links, moves the last ones that do not fit (never a
  `keep` link) into a More menu button, and keeps the menu button pattern.
- **Accessibility**: a `<nav>` named by `label`.
- **Mapping questions**: Does your navbar take a logo slot? Does it put a class on its root? Does
  it handle overflow, and how does it find its items (some measure children by element type: then
  translate `NavLink`s inside `NavList`, as the reference adapter does)?
- **Acceptance**: one line from 1440px down to 390px with no sideways scroll; every section
  reachable, nothing covered or clipped, down to 640px (`pxsig dashboard check`, `top-bar`).
  Required.

### `NavList`

- **Purpose**: the section links, and the More menu for those that do not fit.
- **Props**: `children` (`NavLink`s, possibly `null`), `moreLabel` (since 1.7.0: the More
  trigger's accessible name, and its menu's).
- **Behaviour**: ignore `null` children; keep the order. Measure the links at their natural width
  and again on resize, font load and a label or count change; move the last ones that do not fit
  into More, never a `keep` link; take the free width (`flex: 1 1 0`), never less than More and the
  kept link, and clip. More follows [Top bar](#top-bar), "More".
- **Accessibility**: a list of links; More is a menu button (`aria-haspopup="menu"`,
  `aria-expanded`) named by `moreLabel`, its items `menuitem`s.
- **Mapping questions**: What is your navbar's item container? Does its overflow menu take a name
  from the consumer? Does it re-measure when a count changes, and keep a minimum for More and a
  pinned item?
- **Acceptance**: the links render in order, with the current one marked; the More keyboard of
  [Top bar](#top-bar). Required.

### `NavLink`

- **Purpose**: one section link, with an optional count.
- **Props**: `href` (`#<section>`), `active`, `count`, `countTone` (`info`: asks for action;
  `neutral`: a plain total), `countLabel` (the link's accessible name with its count), `keep`
  (since 1.4.0), `children`.
- **Behaviour**: a plain link: the dashboard follows the hash. One line at its natural width
  (`white-space: nowrap`, `flex-shrink: 0`), its count included. No count at zero; cap long counts
  (99+). `countTone` colours the count's digits (`info`: the accent; `neutral`: the text colour);
  its pill or wash stays neutral (R4). A `keep` link (Help) never moves into the overflow menu: it
  stays in the bar at every width and the other links move first. Without overflow, `keep` changes
  nothing.
- **Accessibility**: `aria-current="page"` when `active`; when there is a count, the accessible name
  includes it (use `countLabel`).
- **Mapping questions**: Does your nav item take a count or badge? Which tone is your attention
  colour? How does your overflow keep an item out of its menu?
- **Acceptance**: Back and Forward move between sections; a screen reader reads "Review Stories, 6
  to review". Required.

### `NavEnd`

- **Purpose**: the controls pinned at the end of the bar.
- **Props**: `className`, `children`.
- **Behaviour**: a row after the list that never wraps or shrinks; put `className` on its root.
  The dashboard decides which of its children show at a width by measuring the bar (the attributes
  it sets on the bar's root, not container queries; [Top bar](#top-bar)).
- **Accessibility**: none of its own.
- **Mapping questions**: Does your navbar have an end slot, after the item list?
- **Acceptance**: the review button, connection badge, theme toggle and status stay on the right,
  on the bar's one line, at every width. Optional (fallback: a `<div>`).

## Core components

### `Button`

- **Purpose**: a command, or a link that looks like one.
- **Props**: `emphasis` (`solid` default, `outline`, `ghost`), `size`, `disabled`, `title`,
  `aria-label`, `onClick`, `href` + `external`, `children`.
- **Behaviour**: with `href`, render an `<a>` styled as the button; `external` opens a new tab
  (`target="_blank" rel="noreferrer"`). Without `size`, inherit the toolbar's. `sm` is the size of a
  toolbar's controls and of a table's actions (R2). The label in the case it is passed (R3).
- **Accessibility**: a native `<button type="button">` or `<a>`; visible focus outline; disabled is
  `disabled`, not just styled.
- **Mapping questions**: Which variants are solid, outline and ghost? How does your button render as
  a link? Does it pick up a toolbar's size?
- **Acceptance**: the inspector's "Storybook" link is an `<a>` that looks like the buttons beside it;
  disabled review buttons cannot be clicked. Required.

### `IconButton`

- **Purpose**: a square button with a glyph or one character (‹ › − +).
- **Props**: `label` (accessible name), `title`, `emphasis` (`outline` default, `ghost`), `size`,
  `disabled`, `onClick`, `children`.
- **Behaviour**: square at the row's height.
- **Accessibility**: `aria-label` from `label`; the glyph is decorative.
- **Mapping questions**: Does your design system have an icon-button size?
- **Acceptance**: the zoom and navigation buttons are square and match the height of the buttons
  beside them. Required.

### `Card`

- **Purpose**: a titled region of a page.
- **Props**: `children` (`CardHeader`, `CardContent`).
- **Behaviour**: a surface with a border or elevation, full width of its column.
- **Accessibility**: no landmark; the title is a heading.
- **Mapping questions**: Card, panel or tile: which one holds tables and charts?
- **Acceptance**: Overview's "Open Items" sits on a card. Required.

### `CardHeader`

- **Purpose**: the card's header: title and description.
- **Props**: `children`.
- **Behaviour**, **Accessibility**: as your design system's card header.
- **Mapping questions**: Is the header a separate part or props of the card?
- **Acceptance**: title and description stack with your spacing. Required.

### `CardTitle`

- **Purpose**: the card's heading.
- **Props**: `children`.
- **Behaviour**: one line of heading text, in the case it is passed (R3).
- **Accessibility**: a heading element at your design system's level for a card.
- **Mapping questions**: Which heading level does your card title use?
- **Acceptance**: the headings outline of a section reads sensibly. Required.

### `CardDescription`

- **Purpose**: a line of muted text under the title.
- **Props**: `mono` (since 1.11.0), `className`, `children` (text, sometimes with `<code>`).
- **Behaviour**: muted, wraps. `mono`: the description is a value (a change, an id), in the mono
  face with tabular figures.
- **Accessibility**: plain text.
- **Mapping questions**: Does your description have a mono or code variant?
- **Acceptance**: a scenario's change description shows in monospace. Required.

### `CardContent`

- **Purpose**: the card's body.
- **Props**: `children` (tables, charts, lists).
- **Behaviour**: padding consistent with the header.
- **Accessibility**: none.
- **Mapping questions**: none beyond the card.
- **Acceptance**: tables fill the card's width. Required.

### `StatGroup`

- **Purpose**: a row of key figures; some are buttons that filter or navigate.
- **Props**: `label`, `items` (`label`, `value`, `unit`, `tone`, `onSelect`, `active`, `icon`,
  `affordance` since 1.10.0), `layout` (`cards` default, `strip`: one band inside a card),
  `className`.
- **Behaviour**: items wrap; a `tone` colours the value, never the label, the tile's background
  or its borders (R4); since 1.8.0 the tile may also have a start edge (a border on its
  inline-start side, or a `::before` / `::after` at most 4px wide) in the tone's own colour, as
  the reference adapter draws its design system's accent edge; the label is a micro label in
  capitals (R3); an item with `onSelect` is a button (`active` is pressed); `icon` sits in its
  corner. A stat card that draws its own corner arrow draws it from `affordance` (`filter`:
  down-left, `link`: up-right) instead of `icon`.
- **Accessibility**: a region named by `label`; selectable items are buttons with `aria-pressed`
  when they filter. A value that a unit follows arrives ending in a space that is read, not drawn,
  so a tile's name keeps them apart ("Findings 1 new · of 1"): render `value` as given.
- **Mapping questions**: Do you have a stat or KPI component? Can its tiles be buttons? Which tones
  does it colour?
- **Acceptance**: on Coverage, a count with a corner arrow filters the table below and shows as
  pressed. Optional (fallback: plain tiles).

### `DataTable`

- **Purpose**: records as rows, sortable by the columns with a `field`.
- **Props**: `rows`, `rowId`, `columns` (`id`, `header`, `field`, `cell(row)`, `align`, `width`),
  `onRowClick`, `search`, `paginate` (`false`: every row).
- **Behaviour**: a column with `field` sorts by it; `cell` renders the cell, else the field's value;
  `onRowClick` makes rows activatable; `search` adds a search field (and a column chooser if you
  have one). Use compact density. Headers in the case of `header` (R3); a cell's buttons come with
  `size="sm"`: draw them at your small size (R2).
- **Accessibility**: a real `<table>` or the ARIA table pattern; sortable headers announce their
  sort; activatable rows respond to Enter as well as a click.
- **Mapping questions**: What is your grid's column type? How are row clicks and keyboard row
  activation done? Is paging on by default?
- **Acceptance**: on Accessibility, clicking or pressing Enter on a rule opens its entries; sorting
  by Entries works. Optional (fallback: a plain sortable table).

### `SidePanelLayout`

- **Purpose**: records and the details of the one selected, side by side (since 1.3.0): the React
  view's functions and entries, with the selected one's details. It holds one `SidePanelMain`,
  then one `SidePanel`.
- **Props**: `children`, `className`.
- **Behaviour**: the panel sits beside the main area while both fit, and overlays the main area from
  the end edge when the container is too narrow for both, the main area keeping its full width
  underneath (a container query, not a viewport one; no page-wide horizontal scroll at the
  dashboard check's narrow width). The three
  parts are a set: export all three or none (with none, the fallback draws all three). A design
  system whose panel needs its own layout around the main area maps that layout here.
- **Accessibility**: no role of its own.
- **Mapping questions**: Does your panel need a layout component around the main area? Does that
  layout fill its parent's height (then size it to its content)?
- **Acceptance**: on Diagnostics › React, a function's details open beside the table. Optional
  (fallback: a flex row, the panel overlaying the main area from the end edge when the layout is
  narrower than 60rem). An adapter written for 1.2.0 or earlier gets the fallback.

### `SidePanelMain`

- **Purpose**: the main area of a `SidePanelLayout`: the records (since 1.3.0).
- **Props**: `children`, `className`.
- **Behaviour**: takes the room the panel leaves; the page scrolls, not this area.
- **Accessibility**: not a landmark (the page already has its `main`).
- **Mapping questions**: Is your layout's main area a `<main>` by default? Use another element.
- **Acceptance**: the table keeps its full height beside the panel. Optional, with the set.

### `SidePanel`

- **Purpose**: the details of one selected record, beside the main area (since 1.3.0).
- **Props**: `open`, `onOpenChange(open)`, `title` (it names the panel), `headingLevel` (default
  3), `closeLabel` (the close button's name), `children`, `className`.
- **Behaviour**: not modal: the rest of the page stays usable. Its close button and Escape inside it
  call `onOpenChange(false)`. Nothing in it renders while it is closed.
- **Accessibility**: a `complementary` landmark named by its title; on open, focus moves into it
  (its heading, or the panel itself when it is focusable), and back to the element that had it on
  close. The close button is named by `closeLabel`, never by a fixed English name.
- **Mapping questions**: Can its close button take an accessible name? Does it have parts whose
  names you cannot set (a resize handle, an expand button)? Leave those off.
- **Acceptance**: on Diagnostics › React › Compiler, activating a row opens its details with focus
  in the panel; Escape closes it and focus returns to the row. Optional, with the set (fallback:
  an `<aside>` beside the table, overlaying it from the end edge when narrow).

### `StatusBadge`

- **Purpose**: a state: icon, tone and label (verdicts, impacts, coverage codes).
- **Props**: `tone`, `icon` (an `IconName`), `label`, `title`, `className`.
- **Behaviour**: icon then label, the icon in the tone's colour; the label in text colour, in the
  case it is passed or in micro caps (`text-transform: uppercase`); no wash or border in the tone's
  colour (R3, R4).
- **Accessibility**: the label is always visible text; the icon is decorative.
- **Mapping questions**: Does your status component take a custom icon and tone, or only presets?
  If only presets, map (tone, icon) to the nearest preset and say so in the conformance note.
- **Acceptance**: the inspector header shows "✓ Pass" in success colour; Help lists every verdict.
  Required.

### `Badge`

- **Purpose**: a short tag (mode, state, "New", connection), not a count of work.
- **Props**: `tone` (`neutral` default), `emphasis` (`subtle` default, `outline`, `solid`), `pulse`
  (live indicator), `title`, `className`, `children`.
- **Behaviour**: inline, small type, in the case it is passed or in tracked micro caps
  (`text-transform: uppercase`, R3). A `tone` colours the text in that tone's own colour (`info`:
  the accent; `neutral`: the text colour); the wash, border and fill of the emphasis stay neutral
  (R4): the plain adapter draws `solid` like `subtle`. Or, since 1.6.0, a tone colours the wash,
  border and dot instead, as your design system's own tinted badges do, in that tone's colour only
  and with the text at AA (4.5:1) on the wash; such a badge may ignore `emphasis`. The reference
  adapter draws `success`, `warning` and `danger` this way.
- **Accessibility**: text; `pulse` must respect reduced motion.
- **Mapping questions**: Which of your badge variants is subtle, outline and solid? Is there a live
  or pulsing dot?
- **Acceptance**: story cards show the mode as an outline tag; the connection badge pulses when live.
  Required.

### `Icon`

- **Purpose**: a glyph from the closed set: `check`, `alert`, `dot`, `ban`, `pause`, `dashed`, `cross`,
  `sun`, `moon`, `arrow-down-left`, `arrow-up-right`, `external`.
- **Props**: `name`, `size` (a CSS size), `className`.
- **Behaviour**: inline, the current text colour.
- **Accessibility**: always `aria-hidden`; the text beside it carries the meaning.
- **Mapping questions**: Which glyph in your set matches each name?
- **Acceptance**: the theme toggle shows a moon in light mode and a sun in dark. Required.

## Controls

### `Dialog`

- **Purpose**: a modal dialog: the inspector (full screen) and the review summary.
- **Props**: `open`, `onOpenChange(open)`, `initialFocus` (a ref), `layout` and `flush` (since
  1.11.0), `className`, `children`.
- **Behaviour**: modal; Esc and the backdrop call `onOpenChange(false)`; no close button of its own
  (the dashboard renders Close). On open, focus `initialFocus` instead of the first control, without
  a focus ring. `layout="full"` (the inspector): the viewport less `0.5rem` each side, no max size,
  a flex column that does not scroll itself (its regions do). `flush`: no padding and no gap, so
  the content's own header rule or progress bar runs edge to edge.
- **Accessibility**: `role="dialog"`, `aria-modal`, named by its `DialogTitle`; focus is trapped and
  returns on close.
- **Mapping questions**: Can your dialog hide its close button? Does it have a full-screen size and a
  no-padding variant? How do you choose the element focused on open?
- **Acceptance**: opening an entry focuses its title; Esc closes it; Tab never leaves it. Required.

### `DialogTitle`

- **Purpose**: the dialog's accessible name.
- **Props**: `ref`, `tabIndex` (the inspector passes `-1` to focus it), `mono` (since 1.11.0),
  `title` (since 1.12.0: the whole name as a tooltip, for a `mono` title cut with an ellipsis),
  `className`, `children`.
- **Behaviour**, **Accessibility**: a heading that names the dialog (`aria-labelledby`). `mono`: the
  name is an identifier (a story id): the mono face at `fontSize.sm` on an 18px line, one line, cut
  with an ellipsis, so the header keeps one height.
- **Mapping questions**: Does your title forward `ref`? Does it have a code or mono variant?
- **Acceptance**: a screen reader announces the entry id on open. Required.

### `DialogDescription`

- **Purpose**: the dialog's description (the entry's reasons).
- **Props**: `micro` (since 1.11.0), `title` (since 1.12.0: the whole text as a tooltip, for a
  `micro` line cut with an ellipsis), `className`, `style`, `children`.
- **Behaviour**, **Accessibility**: as your design system's dialog description. `micro`: one line
  of micro caps (mono, `fontSize.3xs`, `letterSpacing.caps`, uppercase, the muted colour, a 16px
  line), cut with an ellipsis.
- **Mapping questions**: Does your description have a micro-label or caption variant?
- **Acceptance**: the reasons show under the id. Required.

### `Slider`

- **Purpose**: one number on a range: tolerance, swipe position, opacity, cell strength.
- **Props**: `label`, `value`, `onValueChange(value)`, `min`, `max`, `step`, `formatValue`,
  `className`, `disabled` (since 1.2.0).
- **Behaviour**: shows the label and the formatted value; dragging and arrow keys change it. It
  sits in the inspector's toolbar, so label, track and value share one line at the toolbar's
  control height, with `data-control` on the outer element (one control to the layout check). If
  your slider field stacks its label over the track, compose the line from the bare slider.
  Disabled, no drag or key changes the value, `onValueChange` is not called, and the whole line
  (label, track and value) is drawn at 0.5 opacity.
- **Accessibility**: `role="slider"` (or a native range input) named by `label`, with
  `aria-valuetext` from `formatValue`. Disabled, it stays in the accessibility tree with its name
  and value, announced as unavailable (`aria-disabled` or a native `disabled`).
- **Mapping questions**: Does your slider take a single number or an array? Does it show its value?
  Does it take a disabled state that keeps it in the accessibility tree?
- **Acceptance**: in the inspector, moving Tolerance updates the changed-pixel count; with
  Originals on, Tolerance shows disabled. Optional (fallback: a range input). An adapter written
  for 1.1.0 or earlier gets the fallback while the slider is disabled.

### `Switch`

- **Purpose**: an on / off control (highlight, regions, tiles, details).
- **Props**: `checked`, `onCheckedChange(checked)`, `label` (accessible name; the visible text is
  in the caller's `<label>`), `disabled` (since 1.2.0).
- **Behaviour**: toggles on click and Space. Disabled, it does not toggle, `onCheckedChange` is not
  called, and it is drawn at 0.5 opacity (the caller's label dims with it).
- **Accessibility**: `role="switch"` with `aria-checked`. Disabled, it stays in the accessibility
  tree with its name and state, announced as unavailable (`aria-disabled` or a native `disabled`).
- **Mapping questions**: Is your switch a button or a checkbox? Does it accept an accessible name?
  Does it take a disabled state that keeps it in the accessibility tree?
- **Acceptance**: turning Regions off hides the region outlines; with Originals on, Highlight,
  Regions and Detail tiles show disabled. Optional (fallback: a checkbox with `role="switch"`). An
  adapter written for 1.1.0 or earlier gets the fallback while the switch is disabled.

### `SegmentedChoice`

- **Purpose**: exactly one of a few visible options (inspector view mode, variants, diagnostics
  parts).
- **Props**: `label`, `value`, `onValueChange(value)`, `options` (`value`, `label`,
  `accessibleLabel`, `title`).
- **Behaviour**: never calls back with nothing selected (ignore deselection).
- **Accessibility**: a group named by `label`; the selected option is pressed or checked; arrow keys
  move between options if your component supports it.
- **Mapping questions**: Toggle group, segmented control or tabs? Can it be deselected (then guard
  it)?
- **Acceptance**: keys 1–5 in the inspector and clicks on the options switch the view, and the
  selection follows. Optional (fallback: pressed buttons).

### `Toolbar`

- **Purpose**: a row of controls sharing one size and one line.
- **Props**: `size`, `bar` (since 1.11.0), `className`, `children` (`ToolbarStart`, `ToolbarEnd`).
- **Behaviour**: one line at 1280 CSS px (R1), wrapping only on narrower widths; passes `size` to
  the controls inside, so they share one height (R2). The fallback sets `data-size` on its root for
  a stylesheet that sizes your controls from it. `bar` (the inspector's toolbar): a band heading
  its region edge to edge, padding `space.2` / `space.4`, a 1px rule under it in `color.border`,
  the page background, the items of its groups centred; the dashboard passes it only on a row
  without `ToolbarField` labels. The fallback (which the plain adapter uses: it exports no
  `Toolbar`) draws `bar`'s padding, rule and background, but keeps its groups bottom-aligned.
- **Accessibility**: `role="toolbar"` if your design system adds it.
- **Mapping questions**: Does your toolbar propagate a size to its controls? Does it have a bar or
  band variant?
- **Acceptance**: the Stories filters, their labels and the count line up. Optional.

### `ToolbarStart`

- **Purpose**: the toolbar's leading group.
- **Props**: `children`. **Behaviour**: a row at the start. **Accessibility**: none.
- **Mapping questions**: left / start slot name.
- **Acceptance**: controls start at the left edge. Optional.

### `ToolbarEnd`

- **Purpose**: the toolbar's trailing group.
- **Props**: `children`. **Behaviour**: a row pushed to the end. **Accessibility**: none.
- **Mapping questions**: right / end slot name.
- **Acceptance**: the Stories count sits at the right end. Optional.

### `ToolbarField`

- **Purpose**: a labelled control in a toolbar.
- **Props**: `label`, `minInlineSize`, `grow`, `children` (one control).
- **Behaviour**: labels share a top edge, controls a bottom edge; `grow` takes the free space.
- **Accessibility**: the label names the control (a `<label>` wrapping it, or `aria-labelledby`).
- **Mapping questions**: Do you have a form-field component that works inline?
- **Acceptance**: each Stories select is announced with its label. Optional.

### `ToolbarSummary`

- **Purpose**: a count or note on the toolbar's control line.
- **Props**: `live`, `children`.
- **Behaviour**: aligned with the controls' baseline, muted.
- **Accessibility**: `aria-live="polite"` when `live`.
- **Mapping questions**: none.
- **Acceptance**: "1,024 of 1,024" updates as the search narrows. Optional.

### `CopyValue`

- **Purpose**: a command shown as code, with a copy button.
- **Props**: `value`.
- **Behaviour**: copies `value` to the clipboard and confirms briefly.
- **Accessibility**: the button is named; the confirmation is announced.
- **Mapping questions**: Do you have a copy-to-clipboard or code-snippet component?
- **Acceptance**: after rejecting an entry, the re-check command copies. Optional.

### `Kbd`

- **Purpose**: a keyboard key in the inspector's key help.
- **Props**: `children`. **Behaviour**: small keycap. **Accessibility**: a `<kbd>` element.
- **Mapping questions**: Do you have a Kbd component?
- **Acceptance**: the key strip under the stage shows keycaps. Optional.

### `Tooltip`

- **Purpose**: a short hint on hover (since contract 1.1.0): the pxsig, engine and UI contract
  versions and the build on the "pxsig" mark in the top bar (the Help section shows them as text
  too), and the connection badges' hints.
- **Props**: `content` (plain text), `children` (one element that takes a ref and DOM props).
  **Behaviour**: shows `content` on hover after the usual delay. **Accessibility**: the hint is
  tied to the element (`aria-describedby`) while it shows.
- **Mapping questions**: Do you have a Tooltip that wraps an existing element (an `asChild` or
  `render` trigger)?
- **Acceptance**: hovering "pxsig" in the top bar shows the versions. Optional: without it the
  fallback puts `content` in the element's native `title`.

### `Link`

- **Purpose**: a text link (the entry's files).
- **Props**: `href`, `external`, `title`, `className`, `render` (router integration: receives the
  anchor props, returns the element).
- **Behaviour**: `external` opens a new tab and is marked as doing so.
- **Accessibility**: a real `<a href>`; an external link says it opens a new tab (an icon with a text
  alternative, or visible text).
- **Mapping questions**: How does your link component mark external links? How does it integrate a
  router?
- **Acceptance**: the Files list opens each file in a new tab. Optional.

### `Progress`

- **Purpose**: a completion bar, 0–100 (review session, scenario detection).
- **Props**: `value`, `label`, `showLabel` (show the label and the percentage), `className`.
- **Behaviour**: fills to `value`%.
- **Accessibility**: `role="progressbar"` (or `<progress>`) named by `label`.
- **Mapping questions**: Does your progress bar show a label and value?
- **Acceptance**: the session bar fills as entries are decided. Optional.

### `KeyValueList`

- **Purpose**: label → value pairs (metrics, pixel changes, the session summary).
- **Props**: `orientation` (`vertical` default, `horizontal`), `labelWidth`, `children`.
- **Behaviour**: vertical: a label column of `labelWidth`; horizontal: pairs in a row.
- **Accessibility**: a description list (`<dl>`), or equivalent.
- **Mapping questions**: Do you have a description-list or property-list component?
- **Acceptance**: the inspector's Metrics align their values. Optional.

### `KeyValueItem`

- **Purpose**: one pair.
- **Props**: `label`, `children` (the value).
- **Behaviour**, **Accessibility**: a `<dt>` / `<dd>` pair or equivalent.
- **Mapping questions**: as `KeyValueList`.
- **Acceptance**: as `KeyValueList`. Optional.

### `Alert`

- **Purpose**: a message about the page or a dialog: the coverage banner, a check or a React
  analysis that failed, the gate report's warning.
- **Props**: `tone` (`neutral` | `danger`), `label` (the region's name), `children`.
- **Behaviour**: full width, at the top of the page.
- **Accessibility**: a named region; do not use `role="alert"` (it is not urgent).
- **Mapping questions**: Which variant is destructive? Does it take an accessible name?
- **Acceptance**: with coverage errors, the banner shows on every section but the Overview, which
  shows them in its Errors card instead. Optional.

### `AlertTitle`

- **Purpose**: the alert's headline. **Props**: `children`. **Behaviour**: emphasised line.
- **Accessibility**: text. **Mapping questions**: none.
- **Acceptance**: the banner's headline counts the errors and warnings, then the entries with each
  error code. Optional.

### `AlertDescription`

- **Purpose**: the alert's body (setup problems, repair button).
- **Props**: `children`. **Behaviour**: block content. **Accessibility**: none.
- **Mapping questions**: Does your description accept block content (buttons)?
- **Acceptance**: the repair button sits in the banner. Optional.

### `SearchField`

- **Purpose**: a controlled search input (Stories).
- **Props**: `value`, `onValueChange(value)`, `placeholder`.
- **Behaviour**: updates on every keystroke; a clear button if you have one.
- **Accessibility**: `type="search"`, named by the surrounding `ToolbarField`.
- **Mapping questions**: Is your search input controlled with a value callback?
- **Acceptance**: typing narrows the cards at once. Optional.

### `TextField`

- **Purpose**: a controlled single-line text input with a visible label (since 1.5.0): the reason
  a person gives when rejecting an entry in the inspector.
- **Props**: `label`, `value`, `onValueChange(value)`, `maxLength`, `placeholder`,
  `onSubmit(value)`, `autoFocus`.
- **Behaviour**: updates on every keystroke; with `onSubmit`, Enter calls it with the value
  instead of submitting a surrounding form, except while an input method is composing;
  `maxLength` caps what can be typed; `autoFocus` focuses it on mount. Other keys, Escape among
  them, bubble to the caller.
- **Accessibility**: `type="text"` (not `search`), named by its visible `label`; the placeholder is
  a hint, never the name.
- **Mapping questions**: Does your text input render its own label, or is it composed with a label
  component? Does it forward native input props (`maxLength`, `autoFocus`, `onKeyDown`)?
- **Acceptance**: in the inspector, Reject opens the reason field, named by its label; Enter
  submits it. Optional (fallback: a native `<label>` above a native text `<input>`).

### `Select`

- **Purpose**: one value from a list (filters, sort, project).
- **Props**: `value`, `onValueChange(value)`, `options` (`value`, `label`), `label` (accessible name
  when no field labels it), `size`, `inlineSize`.
- **Behaviour**: shows the selected option's label; lists `options`.
- **Accessibility**: a native `<select>` or the listbox pattern; keyboard selection.
- **Mapping questions**: Is your select built from parts (trigger, content, items)? Build them from
  `options`.
- **Acceptance**: the Result filter changes the cards; the project picker reads "Project". Required.

## Charts

### `Chart`

- **Purpose**: bar or line chart (Runs, Diagnostics).
- **Props**: `kind` (`bar`: horizontal grouped bars, one row per `x` category; `line`: lines over an
  ordered `x`), `data`, `series` (`key`, `label`), `x`, `format`, `max`, `height` (CSS),
  `label` (the accessible name: the card's title; since 1.9.0), `summary` (the data in one line of
  text, "Changed entries per run, 14 runs: 3 to 12."; since 1.9.0), `className`.
- **Behaviour**: series take your categorical colours in order; a legend when there is more than one
  series; a tooltip on hover; `format` formats the value axis and tooltip.
- **Accessibility**: the numbers must be reachable without the picture: a tooltip alone is not
  enough. A chart is not a tab stop unless it is interactive, and the dashboard's are: the arrow
  keys move the tooltip from point to point. So the chart is one tab stop that has the name
  (`label`) and the description (`summary`, text with the `hidden` attribute tied by `aria-describedby`, so it is read once, as
  the description, and not again as text),
  with nothing else in it focusable or unnamed. On recharts 3, keep its keyboard layer
  (`accessibilityLayer`, on by default: the SVG is the tab stop, `role="application"` so a screen
  reader passes the arrow keys through) and pass `aria-label` and `aria-describedby` to the chart,
  which recharts puts on that SVG. Do not wrap it in `role="img"`: an image's children are
  presentational, so the tab stop cannot sit inside one. The summary is never drawn, so it moves
  no screen.
- **Mapping questions**: Do you have a chart component, and on which library? Which tokens are your
  categorical colours?
- **Points**: mark each point solid, in the series colour with no outline, small enough that the
  line reads first (the reference draws a 2.5px radius, 3.5px under the pointer).
- **Acceptance**: Runs and the Overview show changed entries per run as a line. Optional (fallback:
  a table of the numbers).

### `Heatmap`

- **Purpose**: tiles coloured by a share (Overview and Coverage: stale entries by component).
- **Props**: `label` (the grid's accessible name), `cells` (`id`, `label`, `value` 0–1, `text`,
  `accessibleLabel`), `legend` (`label`, `low`, `high`), `onSelect`, `className`.
- **Behaviour**: one sequential scale, one hue from light to dark, in five equal steps of `value`
  (`heatStep()` from the contract gives the step; a value of 0 is the plain surface). Tiles keep
  the order given (the dashboard puts the worst first). Each tile shows its `label` and `text`. With
  `onSelect`, each tile is a button. A legend shows the five steps with `low` and `high` at the ends.
- **Accessibility**: tiles are buttons named by `accessibleLabel`; the text on a tile meets 4.5:1 on
  every step in both themes (switch the ink to the surface colour on the dark steps); colour is
  never the only cue, since the count is on the tile.
- **Mapping questions**: Which hue is your sequential (or warning) scale, and which steps of it pass
  against your surface in each theme? Do you have a tile or cell component with a focus style?
- **Acceptance**: Coverage shows its stale entries by component, worst first; a tile opens that
  component. Optional (fallback: plain tiles with a swatch beside the text).

## Styling the diff viewer

The inspector's image stage is built on `pxsig/diff-viewer`, unstyled parts that every adapter
reuses unchanged. The export is TypeScript source (React 19 or later), for a bundler that compiles
TypeScript and JSX, such as the Vite build `pxsig dashboard build` runs; Node cannot load it. The dashboard styles it with the neutral tokens, so your `tokens` already colour
it: `color.border` frames and separates the panes, `color.background` and `color.surfaceRaised`
draw the transparency checker, `color.accent` the active region, the marker and the swipe line,
`color.warning` region outlines, `color.danger` changed tiles, `color.focus` the stage's focus
outline. Check them in both themes on an entry with changes.

To build your own stage, compose the parts: `Root` (state; no element), `Viewport` (pan, zoom,
probe), `Pane`, `Frame`, `Layer`, `Regions`, `Region`, `Marker`, `SwipeHandle`, `Probe`, `ModeGroup`,
`ZoomControls`. State is in `data-*` attributes (`data-mode`, `data-grabbing`, `data-pixelated`,
`data-active`, `data-checked`), geometry in custom properties on the viewport (`--dv-tx`, `--dv-ty`,
`--dv-zoom`, `--dv-split-x`, `--dv-marker-x`, `--dv-marker-y`, `--dv-marker-size`). Every part takes
`className` as a string or a function of its state; `ModeGroup` and `ZoomControls` take `render` to
draw them with your own segmented control and buttons.

## Verify

1. `pxsig dashboard gaps`: no problems, every required component present; each `partial` and
   `bespoke` has a note.
2. `pxsig dashboard build`: the build succeeds.
3. `pxsig dashboard check`: renders every feature's screens ([features.md](features.md)) on your
   build from sample data that ships with pxsig, in both themes, and writes a gallery
   (`node_modules/.cache/pxsig/dashboard-check/index.html`) that sets each screen beside the same
   screen on the prebuilt reference dashboard. It reads none of your project's data and writes
   nothing but that folder. Review the gallery: layout and behaviour should match the reference;
   only the look differs.
   - Exit 1: a screen did not render (its landmark never appeared, or the page threw), breaks a
     region rule (below), or the top bar breaks the `top-bar` rule; the report names the screen
     (or the scenario and width) and the reason. Exit 2: a setup problem: no build, no Chromium,
     an adapter written for an older major contract version, or a flag it cannot use (`--only`
     naming no feature, `--themes`, `--compare`).
   - Each screen is measured against the [region rules](#region-rules) after it renders, at 1280 CSS
     px (a screen with its own width at that width), and each finding names the element that
     breaks the rule (`fidelity` in `report.json`; the gallery, `summary.md` and the command's own
     output list them). Unlike axe and layout findings, any one fails the check:
     - `one-line` (R1): the top bar's controls (not those of an open menu inside it), a
       toolbar's, or a row of actions (two or more control-sized controls side by side in one flex
       row) take more than one line.
     - `size` (R2): the controls on one line of a toolbar or a row of actions differ in height; a
       table's controls differ in height, or one is taller than the page's small size (its smallest
       control outside the tables and stat cards: the dashboard draws toolbars, the top bar's
       buttons and a card's actions at `sm`).
     - `casing` (R3): a column header, heading, top-bar link, button, badge or field label is drawn
       in another case than its text (`text-transform`), or its text is a string of the dashboard's
       copy in another case. Stat labels, the contract's micro labels, are not measured; a badge
       or status badge may be `uppercase` (micro caps), and its text is still compared with the copy.
     - `tone` (R4): a stat card, badge or status badge has a border, background, edge (`::before`,
       `::after`) or shadow in a tone colour (`--pxsig-color-success`, `warning`, `danger`, and
       `accent` for `info`), drawn or mixed with `color-mix()`. A badge may have them in the tone
       it was given (the dashboard adds `pxsig-ui-tone-<tone>` to its `className`), never in
       another; a stat card may have a start edge (a border on its inline-start side, or a
       `::before` / `::after` at most 4px wide) in the one tone its value is drawn in, never in
       another or beside a neutral value; and a badge's text is under 4.5:1 (AA) on its
       background. A selected (pressed) tile is not measured.

     The dashboard adds `pxsig-ui-<Name>` to the `className` of `TopNav`, `StatGroup`, `Badge` and
     `StatusBadge`, so the rules find those regions in any adapter: keep `className` on the root
     element. Everything else is found by role and the box model, as for the layout rules, and
     `data-layout-allow="<reason>"` opts an element out of both.

   - `top-bar`: the top bar swept over widths, from 1440 down to 390 CSS px and back (1440, 1360,
     1280, 1200, 1120, 1024, 960, 880, 800, 720, 640, 560, 480, 430, 390), in the `clean`,
     `changed`, `several-projects` and `long-label` scenarios, while `shell.top-bar` is checked
     (`topBar` in `report.json`; a section of its own in `summary.md` and the gallery). Any finding
     fails the check. At each width: the bar's controls on one line and each label one line box;
     the kept link and More in the bar, neither clipped nor covered, and no clipped control in the
     tab order; More only while it holds a link, holding exactly the sections the bar does not
     show, in the bar's order, between the last link shown and the kept one, and opening and
     closing (Escape returns focus); the end details gone while links are in More; no sideways
     scroll. Across widths: a wider bar never shows fewer links or end controls, and widening shows
     the same bar as narrowing did. It reads `pxsig-ui-TopNav`, roles, the box model and the
     dashboard's own `data-top-bar` marks.
   - Each screen's axe violations are listed in the gallery, `summary.md` and `report.json`
     (whose `axe` is the axe-core version that ran). They are advisory; `--strict` makes any
     violation exit 1.
   - Each screen's layout is measured after it renders, and the findings are listed beside axe
     (`layout` in `report.json`). Advisory too; `--strict` makes any finding exit 1:
     - `overflow`: the page scrolls sideways at 1280 or at 900 CSS px wide.
     - `clipped`: content cut off by `overflow: hidden` or `clip`; text truncated on purpose (an ellipsis,
       a line clamp) passes when a `title` or `aria-label` holds its full text.
     - `controls`: in a row of controls (`role="toolbar"`, `data-toolbar`, `data-control-row`),
       the controls on one line differ in height or bottom edge, or the labels of its fields
       (`data-toolbar-field`) differ in top edge. A control made of parts (a switch and its text, a
       slider with its label and value, a segmented group) is measured as its outermost
       `data-control` element. A row of controls whose root is not `role="toolbar"` is measured
       only when it carries `data-toolbar` or `data-control-row`.
     - `edge`: text or a control within 2px of a drawn border of the region that frames it.
     - `overlap`: two controls drawn over each other, or one covered by another (an open menu
       drawn over the page's controls is not).

     The rules read roles and the box model, not class names, so they apply to any adapter. An
     element opts out with `data-layout-allow="<reason>"`. While a modal `<dialog>` is open, only
     what is inside it is measured: the page behind it is inert.

   - Each screen's alignment is measured from its screenshot, not from the styles, and listed as
     `alignment` in `report.json` (a column and a section of its own in `summary.md` and the
     gallery). Advisory; `--strict` makes any finding exit 1.
     - `aligned`: a dot or an icon (an `svg`, or a drawn box up to 16px) is centred on its label's
       capitals within 0.5px. The capitals are found by character (capitals and digits; every
       letter of a label drawn `text-transform: uppercase`), and both inks are read from the
       screenshot with sub-pixel edges, so the measure is what the browser drew after snapping.
       Those edges come from anti-aliasing, good to about 0.1px, so an offset counts past 0.6px:
       a row centred exactly, whose text the browser snaps half a pixel to its baseline, passes.
       A label with no capital or digit is not measured.
     - `whole-pixel`: a small component (at most 32px tall and 320px wide) that draws an edge (a
       border, a background, a shadow) has its top and bottom on whole device pixels. Off them, the
       browser snaps the border, the background and the text each its own way, and a dot drifts
       off the text. Along a line a box after text starts where the text's advances end, which is
       fractional in any design system, so the inline edges are not measured.

     Each finding names its cause: where the half pixel comes from (centred in an odd space, as
     `(43 − 22) / 2 = 10.5`; a fractional margin, padding or transform; an earlier sibling of
     fractional height), or that the graphic is centred on its line box rather than on the
     capitals. Components behind another layer are not measured. `data-layout-allow="<reason>"`
     opts an element out of every layout rule; `data-layout-allow="aligned, whole-pixel: <reason>"`
     out of the rules it names only. A half pixel whose cause is an element opted out of
     `whole-pixel` (say, a design-system header of fractional height) is that element's, and is
     not reported again on what follows it.

   - `--compare <dir>`: each screen against the same screen of an earlier check's output (its
     `--out`), compared by the pxsig engine with the gates stories get. Changed screens are listed
     in `summary.md` and `report.json` (`compare` per screen: status, SSIM, changed cells), and
     the gallery shows the earlier screenshot and the changed pixels beside each, with a filter for
     changed screens only. Advisory: a change never fails the check. Use it to see what a change to
     your adapter or design system moves: check before, keep that `--out`, check after with
     `--compare` pointing at it.
   - `--only <feature,…>` checks part of it while you work on one feature; `--themes dark` one theme.
   - The components each screen left to the dashboard's fallbacks are listed beside it.
4. Without Chromium (`npx playwright install chromium` installs it), do it by hand instead: serve
   your build with your project's data (`pxsig serve`; its first line names the dashboard it
   serves), walk [features.md](features.md) section by section in both themes, compare each
   section and the inspector on one entry with changes against the prebuilt dashboard (what `pxsig
   serve` serves when `PXSIG_DASHBOARD_DIR` is unset and no served project names an adapter in
   `dashboard.ui`), and run axe on each section and the open inspector.
5. Run `tsc --noEmit` in your project: the contract's types catch prop-shape changes at compile time.
6. Update `conformance.json` with what you found.

The plain adapter, the shape to start from, is checked this way in pxsig itself on every pull
request and push to main (the screens workflow's "Dashboard screens (plain)" job): its screens in
both themes, strict (axe, layout, alignment, fidelity, the top bar), each rendered twice, against
its committed baselines (`packages/dashboard/plain/.pxsig`). A screen that changed, is new, did not
render, rendered differently twice or has a finding fails the job until its baseline is reviewed and
committed, so an adapter copied from plain starts from a look that was reviewed. The job is not one
of the checks a release requires.

## Source parity

A screen can match its own baseline and still not match the design system: nothing compares the
adapter's component with the design system's own story of it. Source parity does. In
`conformance.json`, a component may list the stories it is drawn like, each with the contract props
that draw it:

```json
"Badge": {
  "status": "full",
  "parity": [
    {
      "story": "components-badge--live",
      "args": { "children": "Live" },
      "props": { "tone": "success", "pulse": true },
      "children": "Live"
    }
  ]
},
…
"parity": { "storyRoot": "#storybook-root > div > *", "globals": { "dark": "theme:dark", "light": "theme:light" } }
```

- `story`: the Storybook story id. `args`: set in the story's URL (Storybook's `args=`: letters,
  digits, spaces, `_` and `-`, numbers and booleans), so the story draws the dashboard's text.
- `props` and `children`: the contract component's props, as JSON (an icon by its name).
- `expect`: `[{ "element": "root/0 <span>", "property": "height", "reason": "…" }]`, a difference you
  make on purpose. It is reported as expected, with its reason; `element` unset matches any.
- At the top, `parity.storyRoot`: the selector of a story's component under your Storybook's
  decorators (default `#storybook-root > *`); `parity.globals`: the Storybook globals for each
  theme.

Both sides render in one Chromium, launched as every pxsig capture is, at 1280×900, motion frozen,
in each theme: the story in your built Storybook (its centred or padded layout set aside, so the
root sits where your decorators put it), and the component on a page built with your adapter and
the dashboard's own page styles, inset as the story is. For the root and every element under it,
matched by position in the tree (an `svg` is one element), it compares:

- the box model: `box-sizing`, `display`, alignment, gaps, paddings and border widths, and the box
  relative to the root, within 0.5px;
- the font: family, size, weight, style, line height, letter spacing, text transform, and whether
  the face is loaded;
- the rendered alignment: each dot or icon's offset from its label's capitals, read from the
  screenshots as the `aligned` rule reads it, within 0.5px.

Computed lengths match within 0.01px; strings exactly. Colour is not compared: how a tone shows is
the region rules' (R4). A difference names the component, the story, the element, the property and
both values. Inherited values count: a component that relies on your design system's global
stylesheet (a reset, the body's line height) shows here when the dashboard does not load it.

Run it in your project, beside `pxsig.config.json`:

```bash
npx storybook build -o storybook-static     # in your design system: its built Storybook
pxsig dashboard parity --storybook <that folder> [--ui ./pxsig-ui] [--themes dark,light]
```

You supply three things: your design system's built Storybook (the folder holding `iframe.html`,
with the stories your pairs name), the `parity` lists in your adapter's `conformance.json`, and
the project's Vite (as for `pxsig dashboard build`; `--build <dir>` takes a parity page built
before instead). Each setup problem says which is missing (exit 2). The output goes to
`node_modules/.cache/pxsig/dashboard-parity` (`--out`): `summary.md`, `report.json` and the
screenshots of both sides. Exit 1 on a difference not listed in `expect`, a pair that did not
render (the message says whether the story or the adapter side failed, and what to check), or a
malformed `parity` entry.

Draw the difference away in the adapter rather than listing it: the reference adapter gives the
design system's components their base styles, scoped to those components (`base.css.ts`), so its
pairs match. This repository runs the command on the reference adapter in pxsig's container
(`node scripts/parity-check.mjs --storybook <built Storybook> --container`, the screens workflow).
