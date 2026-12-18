# Example: a monorepo with two projects behind one Storybook

`pxsig.workspace.json` lists the projects; each has its own `pxsig.config.json` and its own store.
One install of pxsig at the root serves both, and `apps/storybook` renders the stories of both.

| Project | Folder           | Store                                                                                                      |
| ------- | ---------------- | ---------------------------------------------------------------------------------------------------------- |
| `ui`    | `packages/ui`    | `packages/ui/.pxsig/` (layout `package`)                                                                   |
| `forms` | `packages/forms` | baselines beside each component in `__pxsig__/` (layout `colocated`), the rest in `packages/forms/.pxsig/` |

`forms` depends on `ui`, so an edit to `packages/ui/src` marks the `forms` entries that import it
as affected (`affects.workspaceDeps`, on by default).

```bash
pnpm install
pnpm build-storybook
npx pxsig projects
npx pxsig manifest --project ui && npx pxsig manifest --project forms
npx pxsig check --full --project ui
npx pxsig serve                      # one dashboard for both projects
```

Nothing else needs to run: when no Storybook answers at `storybook.url`, pxsig serves the build in
`apps/storybook/storybook-static/` (`storybook.staticDir` in `pxsig.workspace.json`) itself, on a
free port. A running `storybook dev` on port 6407 works too.

`.github/CODEOWNERS` routes baseline changes to two teams: the design team owns the stores and
`Button`, the forms team owns `TextField`. See [docs/codeowners.md](../../docs/codeowners.md).

The `pnpm.overrides` entry in `package.json` lifts `glob` under Storybook's docgen plugin to a
release with a security fix (the plugin's range stops at glob 13). It can go once the plugin allows
glob 14.

`typescript@^6` in `apps/storybook` is there for Storybook 11, which reads component props with the
TypeScript compiler API. Without it, the lockfile had TypeScript 7.0.2 as Storybook's peer
dependency; 7.0 has no such API, so `storybook build` warned and fell back to the deprecated builder
docgen.
