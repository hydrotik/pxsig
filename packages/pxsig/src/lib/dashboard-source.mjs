/**
 * lib/dashboard-source.mjs — the dashboard source this package ships, its modules, the adapter in
 * force, and Vite from the current project: what `pxsig dashboard build | gaps | check | parity`
 * (dashboard.mjs, dashboard-check.mjs, dashboard-parity.mjs) share.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
/** @import { Flags } from '../types.js' */
/** @import { DashboardBuildConfig, PackageExports } from '../types/t4.js' */

const pkg = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NEEDS = [
  'vite',
  '@vitejs/plugin-react',
  '@vanilla-extract/vite-plugin',
  'react',
  'react-dom',
];

/** The dashboard source shipped in this package, or the sibling folder in a source checkout. */
export function dashboardSource() {
  // Installed: the copy packed into this package. In a source checkout: the live sources beside it.
  const installed = pkg.split(sep).includes('node_modules');
  for (const dir of installed
    ? [join(pkg, 'dashboard')]
    : [join(pkg, '..', 'dashboard'), join(pkg, 'dashboard')])
    if (
      existsSync(join(dir, 'build-config.mjs')) &&
      existsSync(join(dir, 'src', 'ui', 'contract.ts'))
    )
      return dir;
  throw new Error(
    'the dashboard source is not in this pxsig package (expected dashboard/ beside src/)'
  );
}

/**
 * A module of the dashboard source, by its file name there.
 * @type {(dir: string, file: string) => Promise<unknown>}
 */
export const load = (dir, file) => import(pathToFileURL(join(dir, file)).href);

/**
 * The adapter in force (--ui, else PXSIG_UI_ADAPTER, else dashboard.ui in ./pxsig.config.json, else
 * a default: build-config.mjs `adapterSpec`); a name or a path.
 * @param {Flags} flags
 * @param {string} cwd
 */
export async function adapterOf(flags, cwd) {
  // The dashboard source's own module (packages/dashboard/build-config.mjs).
  const { resolveAdapter } = /** @type {DashboardBuildConfig} */ (
    await load(dashboardSource(), 'build-config.mjs')
  );
  return resolveAdapter({ adapter: typeof flags.ui === 'string' ? flags.ui : undefined, cwd });
}

/**
 * Vite's module, @vitejs/plugin-react's default export and the vanilla-extract plugin, from the
 * project in `cwd` (each package's ESM entry, so Vite's CJS shim and its warning stay out). Throws,
 * naming what to install, when one is missing.
 * @param {string} cwd
 * @param {DashboardBuildConfig['packageDir']} packageDir
 * @param {string} command what needs them, for the message (`build`, `parity`)
 */
export async function projectVite(cwd, packageDir, command) {
  const missing = NEEDS.filter((n) => !packageDir(n, [cwd]));
  if (missing.length)
    throw new Error(
      `pxsig dashboard ${command} runs Vite from this project and needs: ${missing.join(', ')}. Install them as devDependencies (e.g. pnpm add -D ${missing.join(' ')}).`
    );
  // The package's ESM entry (its `import` export), so Vite's CJS shim and its warning stay out.
  /** @type {(n: string) => Promise<unknown>} */
  const imp = (n) => {
    // Every NEEDS package was found just above.
    const dir = /** @type {string} */ (packageDir(n, [cwd]));
    // The package's own package.json: the keys that name its entry.
    const {
      exports: ex,
      module: mod,
      main,
    } = /** @type {{ exports?: PackageExports | Record<string, PackageExports>, module?: string, main?: string }} */ (
      JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    );
    /** @type {(e: PackageExports) => string | null | undefined} */
    const pick = (e) =>
      typeof e === 'string' ? e : e && (pick(e.import) ?? pick(e.default) ?? pick(e.node));
    const entry =
      // A string `exports` has no '.' key: undefined there, and the string itself after it.
      pick(
        /** @type {Record<string, PackageExports> | null | undefined} */ (ex)?.['.'] ??
          (typeof ex === 'string' ? ex : null)
      ) ??
      mod ??
      main ??
      'index.js';
    return import(pathToFileURL(join(dir, entry)).href);
  };
  // Vite's `build` (and from 8 its `parseSync`), @vitejs/plugin-react's default export, the
  // vanilla-extract plugin: passed on to dashboardConfig and Vite as they are.
  const vite =
    /** @type {{ build(config: Record<string, unknown>): Promise<unknown>, version?: string, parseSync?: unknown }} */ (
      await imp('vite')
    );
  const react = /** @type {{ default: unknown }} */ (await imp('@vitejs/plugin-react')).default;
  const { vanillaExtractPlugin } = /** @type {{ vanillaExtractPlugin: unknown }} */ (
    await imp('@vanilla-extract/vite-plugin')
  );
  return { vite, react, vanillaExtractPlugin };
}
