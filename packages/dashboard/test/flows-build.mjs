/**
 * flows-build.mjs — the dashboard build the flows tests open: the plain example adapter (or
 * PXSIG_FLOWS_ADAPTER), compiled by the React Compiler as the shipped build is (vite.config.mjs).
 * test/run.mjs builds it once for a whole test run; a flows file run on its own builds its own
 * (flows-helpers.mjs `setupFlows`).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dashboard = path.dirname(here);
const repo = path.resolve(dashboard, '..', '..');

/**
 * Builds the flows dashboard into `outDir`.
 * @param {string} outDir
 */
export async function buildFlows(outDir) {
  const { build } = await import('vite');
  const react = (await import('@vitejs/plugin-react')).default;
  const { vanillaExtractPlugin } = await import('@vanilla-extract/vite-plugin');
  const { dashboardConfig } = await import('../build-config.mjs');
  const { reactCompiler } = await import('../react-compiler.mjs');
  const config = await dashboardConfig({
    // PXSIG_FLOWS_ADAPTER runs the flows on another adapter (`hydrotik`, with PXSIG_DS_SOURCE).
    adapter: process.env.PXSIG_FLOWS_ADAPTER ?? path.join(repo, 'examples/custom-ui/pxsig-ui'),
    cwd: repo,
    outDir,
    resolveFrom: [dashboard],
    react,
    compiler: reactCompiler(),
    vanillaExtractPlugin,
  });
  await build({ ...config, configFile: false, logLevel: 'silent' });
}
