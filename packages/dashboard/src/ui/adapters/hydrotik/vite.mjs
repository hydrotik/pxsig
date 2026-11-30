/// <reference types="node" />
/**
 * Build settings for the hydrotik adapter. @hydrotik/design-system is not published: the build
 * compiles it, its tokens and its theme provider from a local checkout of the monorepo that holds
 * them, named by PXSIG_DS_SOURCE.
 *
 * An adapter folder may carry a `vite.mjs` like this one; the dashboard build merges what it
 * returns ({ alias, allow, dedupe, optimizeDepsExclude, classPrefixes }) into its own config.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Package name → folder, for every package.json one level under the checkout's package folders.
 * @param {string} root
 * @returns {Record<string, string>}
 */
export function packagesIn(root) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const group of ['packages', 'apps']) {
    const dir = path.join(root, group);
    if (!existsSync(dir)) continue;
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const pj = path.join(dir, d.name, 'package.json');
      if (!d.isDirectory() || !existsSync(pj)) continue;
      try {
        // A package.json: its `name` is the key; one with no name is not a package to alias.
        const { name } = /** @type {{ name?: unknown }} */ (JSON.parse(readFileSync(pj, 'utf8')));
        if (typeof name === 'string' && name) out[name] = path.join(dir, d.name);
      } catch {
        // not a package
      }
    }
  }
  return out;
}

/** How messages name the folder: never its path, which can hold a user name. */
const FOLDER = 'the design-system folder (PXSIG_DS_SOURCE)';

/** The packages the aliases below take from the design system's own node_modules. */
const RUNTIMES = ['@vanilla-extract/css', '@vanilla-extract/recipes', 'recharts'];

/**
 * Why the design-system folder cannot be built from, in one line that names the fix, or null when
 * it can: it has the design-system packages, and the design system's dependencies are installed
 * (without them Vite fails on every import the design system makes, and none of its errors says
 * to install). The message never holds the folder's path.
 * @param {string} source
 * @returns {string | null}
 */
export function dsFolderProblem(source) {
  const pkgs = packagesIn(source);
  const missing = ['@hydrotik/design-system', '@hydrotik/tokens', '@hydrotik/theme-provider'].find(
    (name) => !pkgs[name]
  );
  if (missing)
    return `[pxsig ui] ${missing} not found in ${FOLDER}: name a checkout of the design-system monorepo`;
  const ds = pkgs['@hydrotik/design-system'];
  /** @type {string[]} */
  let deps = [];
  try {
    const pj = /** @type {{ dependencies?: Record<string, string> }} */ (
      JSON.parse(readFileSync(path.join(ds, 'package.json'), 'utf8'))
    );
    deps = Object.keys(pj.dependencies ?? {});
  } catch {
    // packagesIn read it a moment ago; the runtimes below are still checked
  }
  const absent = [...new Set([...RUNTIMES, ...deps])].filter(
    (name) => !existsSync(path.join(ds, 'node_modules', name, 'package.json'))
  );
  if (absent.length)
    return `[pxsig ui] ${FOLDER} has no installed dependencies (${absent.length === 1 ? absent[0] : `${absent[0]} and ${absent.length - 1} more`} missing): run \`pnpm install\` in that folder, then build again`;
  return null;
}

/**
 * The build settings the dashboard build merges into its config.
 * @returns {{ allow: string[], alias: Record<string, string>, optimizeDepsExclude: string[], classPrefixes: Record<string, string> }}
 */
export default function hydrotik() {
  const source = process.env.PXSIG_DS_SOURCE;
  if (!source || !existsSync(source))
    throw new Error(
      '[pxsig ui] the hydrotik adapter needs PXSIG_DS_SOURCE: a checkout of the design-system monorepo'
    );
  const problem = dsFolderProblem(source);
  if (problem) throw new Error(problem);
  const pkgs = packagesIn(source);
  /** @param {string} name @returns {string} */
  const need = (name) =>
    pkgs[name] ??
    (() => {
      throw new Error(`[pxsig ui] ${name} not found in ${FOLDER}`);
    })();
  const ds = need('@hydrotik/design-system');
  const dsModules = path.join(ds, 'node_modules');
  return {
    allow: [source],
    alias: {
      '@hydrotik/design-system/chart': path.join(ds, 'src/chart.ts'),
      '@hydrotik/design-system/fonts': path.join(ds, 'src/fonts.ts'),
      // Before `/styles`: an alias also matches the names under it.
      '@hydrotik/design-system/styles/scoped': path.join(ds, 'src/styles-scoped.ts'),
      '@hydrotik/design-system/styles': path.join(ds, 'src/styles.ts'),
      '@hydrotik/design-system': path.join(ds, 'src'),
      '@hydrotik/tokens': path.join(need('@hydrotik/tokens'), 'src'),
      '@hydrotik/theme-provider': path.join(need('@hydrotik/theme-provider'), 'src'),
      // One copy of each runtime: the design system's vanilla-extract and charts.
      '@vanilla-extract/css': path.join(dsModules, '@vanilla-extract/css'),
      '@vanilla-extract/recipes': path.join(dsModules, '@vanilla-extract/recipes'),
      recharts: path.join(dsModules, 'recharts'),
    },
    // Every class the design system's stylesheets define starts `ds-`: base.css.ts gives
    // those elements the design system's base styles, and leaves the dashboard's own alone.
    classPrefixes: { [ds]: 'ds-' },
    optimizeDepsExclude: [
      '@vanilla-extract/css',
      '@vanilla-extract/css/fileScope',
      '@vanilla-extract/recipes',
    ],
  };
}
