/**
 * run.mjs — the dashboard suite (`pnpm test`): builds the flows dashboard once (flows-build.mjs),
 * then runs the test files with `node --test`, each flows file serving that build (PXSIG_FLOWS_BUILD)
 * instead of building its own. Arguments go to `node --test`; with none, every test/*.test.mjs runs.
 * When the build fails, the error is printed and each flows file builds (and reports) on its own.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFlows } from './flows-build.mjs';

const dashboard = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const out = mkdtempSync(path.join(tmpdir(), 'pxsig-flows-'));
const env = { ...process.env };
// Only this run's build: one left in the shell is not reused.
delete env.PXSIG_FLOWS_BUILD;
try {
  await buildFlows(out);
  env.PXSIG_FLOWS_BUILD = out;
} catch (e) {
  console.error(`the shared flows build failed; each flows file builds its own:\n${String(e)}`);
}
let status = 1;
try {
  status =
    spawnSync(process.execPath, ['--test', ...(args.length ? args : ['test/*.test.mjs'])], {
      cwd: dashboard,
      env,
      stdio: 'inherit',
    }).status ?? 1;
} finally {
  rmSync(out, { recursive: true, force: true });
}
process.exit(status);
