# Storybook addon

`@pxsig/storybook-addon` shows pxsig inside Storybook: a "PXSIG: Visual regression" panel for the
current story, and a status dot on every story in the sidebar. It is a thin client of the pxsig
server (`pxsig serve`): it renders nothing and writes no baselines. At `storybook build` it runs
pxsig once to write the snapshot file the build carries ([below](#on-a-deployed-storybook)).

## Install

```bash
npm install -D @pxsig/storybook-addon
```

Register it in `.storybook/main.ts` (or `main.js`):

```ts
const config = {
  addons: ['@pxsig/storybook-addon'],
};
export default config;
```

With options:

```ts
addons: [{ name: '@pxsig/storybook-addon', options: { server: 'http://127.0.0.1:6070' } }],
```

| Option     | Meaning                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------- |
| `server`   | The pxsig server's URL. Only needed when the server is not found on its own.                    |
| `snapshot` | `false`: `storybook build` writes no `pxsig-snapshot.json` ([below](#on-a-deployed-storybook)). |

The addon needs Storybook 10 or later (the examples in this repository test with 10). Its
manager code imports `storybook/manager-api` and `storybook/internal/components` from your
Storybook install. Storybook is an optional peer dependency, so npm does not install one
with the addon: the addon runs inside the Storybook the project already has.

Then start the server from the repository root:

```bash
npx pxsig serve --watch
```

## Finding the server

The preset runs in Node when Storybook starts. It walks up from Storybook's config folder to the
pxsig workspace and gives the manager page a list of candidate URLs, in this order:

1. the `server` option;
2. the URL in `<workspace>/node_modules/.cache/pxsig/server.json`, written by the running server;
3. `server.port` from `pxsig.workspace.json`;
4. `http://127.0.0.1:6070`.

A `pxsig-server` key in the browser's `localStorage` goes before all of them. The panel uses the
first candidate that answers `/__pxsig/status` for this workspace, and keeps it until it stops
answering. The preset also gives the page the workspace's id (a hash of its path, never the path),
and the server's status answer names its own: a server for another workspace is passed over. One
from pxsig 0.6 or earlier names none, and is used only at candidates 1–3, never at the default port
alone. The `localStorage` key is used whatever it answers.

The server must accept the addon's requests. It accepts POSTs from the origin of every served
project's `storybook.url`, so set `storybook.url` to the address Storybook really runs on.

## Sidebar statuses

The dots come from `/__pxsig/status` and refresh on the server's event stream. With
`pxsig serve --watch`, editing a component re-checks it and the dots update without a reload.

| pxsig state                 | Storybook status                  |
| --------------------------- | --------------------------------- |
| `pass`, `drift`, `approved` | success                           |
| `changed`, `flaky`, `new`   | warn: needs review, not a failure |
| `rejected`, `error`         | error                             |
| `skipped`, not checked      | unknown                           |

The tooltip lists each mode's state and SSIM.

Integrity can raise a story's status. An error-severity code (`unregistered`, `never-checked`,
`missing-baseline-image`, `render-error`) turns the dot red, and a story that no entry covers gets
a red dot too, so a gap shows without opening the panel.

## Panel

- A header with the story's status per mode, an integrity badge when the story has an issue, and
  three buttons:
  - **Check story** queues a render and check of every entry of this story (a story that is not
    in the manifest yet is registered first, its entries NEW and unapproved);
  - **Check all** queues every entry, in every project the server holds;
  - **Open dashboard** opens the dashboard on this story.
- Below it, the dashboard's inspector for the story: baseline, current render and diff, with
  approve and reject. The panel is a frame on another site, where the dashboard link is not sent,
  so a decision opens a small window of the pxsig server for a moment: it records the decision and
  closes. That needs the dashboard link in this browser (opened once since `pxsig serve` started);
  without it the window says to open the link first. The browser may ask to allow pop-ups for
  Storybook once.

The header and its buttons take their colours from Storybook's theme, and the inspector and the
dashboard open in Storybook's light or dark mode (`?theme=` on the dashboard URL, which wins over
the mode the dashboard remembers).

When the server is not running, the panel says so and shows the command to start it.

## On a deployed Storybook

The live panel is for a Storybook served from this computer (`localhost`, `127.0.0.1`, `[::1]`).
On any other address (a Storybook deployed to dev, UAT or pre-prod) the addon makes no request to
any pxsig server, shows no sidebar dots, and its panel is read-only: the snapshot `storybook
build` wrote into the build as `pxsig-snapshot.json`, from the store as checked out where the build
ran ([team.md](team.md#a-deployed-storybook)). Without one, the panel says pxsig runs on a
developer's own computer and makes no connection. A `pxsig-server` key in the browser's
`localStorage` still forces the live panel.

`storybook build` runs the workspace's own pxsig for the snapshot (`pxsig snapshot`, a few
seconds). Without pxsig installed, or when the command fails, the build prints one warning and
goes on without the file. To leave it out:

```ts
addons: [{ name: '@pxsig/storybook-addon', options: { snapshot: false } }],
```

## Several projects

One Storybook can show stories from several projects, and one server can hold several projects.
The addon sends only story and entry ids; the server works out which project owns each one.
