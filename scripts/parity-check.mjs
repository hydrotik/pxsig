#!/usr/bin/env node
/**
 * parity-check.mjs — `pxsig dashboard parity` on this repository's reference adapter, as the screens
 * workflow runs it: the parity page built here with this checkout's own Vite (packages/dashboard),
 * then the command run on it, in pxsig's image with `--container` (docker/screens-image.json), as
 * pxsig's own screens are rendered.
 *
 *   node scripts/parity-check.mjs --storybook <dir> [--ui <adapter>] [--out <dir>] [--themes dark,light] [--container]
 *
 * --storybook   the design system's built Storybook, inside this checkout (the container sees it)
 * --ui          the adapter (default: this repository's build, as `pnpm build:dashboard` picks it:
 *               hydrotik on PXSIG_DS_SOURCE, else on the pinned design-system checkout)
 * --out         default target/parity: report.json, summary.md, shots/, and the page in page/
 *
 * Exit: `pxsig dashboard parity`'s (0 match · 1 a difference or a pair that did not render · 2
 * setup), or 2 when Docker fails.
 */
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flags } from './lib/flags.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');

const USAGE =
  '[parity] usage: node scripts/parity-check.mjs --storybook <dir> [--ui <adapter>] [--out <dir>] [--themes dark,light] [--container]';

async function main() {
  const { values: args } = flags(
    process.argv.slice(2),
    {
      storybook: { type: 'string' },
      ui: { type: 'string' },
      out: { type: 'string' },
      themes: { type: 'string', default: 'dark,light' },
      container: { type: 'boolean', default: false },
    },
    USAGE
  );
  const storybook = args.storybook;
  if (!storybook) {
    console.error(USAGE);
    process.exit(2);
  }
  const out = resolve(args.out ?? join(repo, 'target', 'parity'));
  // The repository's build in force, as `pnpm build:dashboard` picks it (scripts/dashboard-build.mjs):
  // hydrotik on PXSIG_DS_SOURCE, else on the pinned checkout (PXSIG_DS_DIR or target/design-system).
  if (!args.ui) {
    const { repoBuildEnv } = await import('./dashboard-build.mjs');
    Object.assign(process.env, repoBuildEnv().add);
  }
  const { resolveAdapter } = await import('../packages/dashboard/build-config.mjs');
  const ui = resolveAdapter({ adapter: args.ui, cwd: repo });
  const page = join(out, 'page');
  rmSync(page, { recursive: true, force: true });
  const { buildParityPage } = await import('../packages/dashboard/parity-page.mjs');
  await buildParityPage({ adapter: ui.file, cwd: repo, outDir: page });
  console.log(`[parity] built the parity page with the ${ui.name} adapter`);
  // The adapter by its folder: the container sees neither PXSIG_UI_ADAPTER nor a config, and the
  // checkout is mounted at its own path there.
  const rest = [
    'dashboard',
    'parity',
    '--storybook',
    resolve(storybook),
    '--ui',
    ui.dir,
    '--build',
    page,
    '--out',
    out,
    '--themes',
    args.themes,
  ];
  const bin = 'packages/pxsig/bin/pxsig.mjs';
  if (args.container) {
    const { dockerArgs, dockerText, pinnedImage, platformProblem } =
      await import('./screens-container.mjs');
    const user =
      process.getuid && process.getgid ? `${process.getuid()}:${process.getgid()}` : null;
    const image = pinnedImage(repo);
    const problem = platformProblem(image, dockerText);
    if (problem) {
      console.error(`[parity] ${problem}`);
      process.exit(2);
    }
    const r = spawnSync('docker', dockerArgs({ image, repo, user, args: rest, script: bin }), {
      stdio: 'inherit',
    });
    if (r.error || r.status === null || r.status >= 125) {
      console.error(`[parity] docker: ${r.error?.message ?? `exit ${r.status}`}`);
      process.exit(2);
    }
    process.exit(r.status);
  }
  const r = spawnSync(process.execPath, [join(repo, bin), ...rest], {
    stdio: 'inherit',
    cwd: repo,
  });
  process.exit(r.status ?? 2);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
