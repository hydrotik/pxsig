#!/usr/bin/env node
/**
 * check-lint-warnings.mjs — the oxlint warning count may only go down.
 *
 * Runs oxlint over the repository (the same scope as `pnpm lint`), counts warnings per file and
 * rule, and fails when any file gained one against scripts/lint-warnings-baseline.json. Errors are
 * `pnpm lint`'s job.
 *
 * Usage:
 *   node scripts/check-lint-warnings.mjs            exit 0 no file got worse, 1 otherwise,
 *                                                   2 the baseline file is missing
 *   node scripts/check-lint-warnings.mjs --update   lower the baseline to what is left
 *   node scripts/check-lint-warnings.mjs --init     record the current counts (first run only)
 *
 * A warning that is right to keep gets an inline oxlint disable with a reason, not a higher
 * baseline.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flags } from './lib/flags.mjs';
import { countWarnings, ratchet, total } from './lib/lint-ratchet.mjs';
/** @import { OxlintDiagnostic, RatchetBaseline } from './types.js' */

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = join(repoRoot, 'scripts', 'lint-warnings-baseline.json');
const {
  values: { update, init },
} = flags(
  process.argv.slice(2),
  { update: { type: 'boolean', default: false }, init: { type: 'boolean', default: false } },
  'usage: node scripts/check-lint-warnings.mjs [--update | --init]'
);
// oxlint's own launcher, run by this Node: no shell and no package-manager shim on any OS.
const oxlint = join(
  dirname(createRequire(import.meta.url).resolve('oxlint/package.json')),
  'bin',
  'oxlint'
);

/** @type {string} */
let raw;
try {
  raw = execFileSync(process.execPath, [oxlint, '--type-aware', '--format', 'json'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
} catch (err) {
  // oxlint exits non-zero when there are errors; the JSON is still on stdout.
  // execFileSync's error, with encoding 'utf8': its stdout is a string.
  raw = /** @type {{ stdout: string }} */ (err).stdout;
}
// oxlint's --format json output: { diagnostics: [...] }.
const current = countWarnings(
  /** @type {{ diagnostics: OxlintDiagnostic[] }} */ (JSON.parse(raw)).diagnostics
);

const DESCRIPTION =
  'oxlint warnings per file and rule. A file may not gain a warning; lower with ' +
  '`node scripts/check-lint-warnings.mjs --update` after fixing some. See scripts/check-lint-warnings.mjs.';

const r = ratchet({
  // The baseline this script writes (below); null when the file is missing.
  baseline: existsSync(baselinePath)
    ? /** @type {RatchetBaseline} */ (JSON.parse(readFileSync(baselinePath, 'utf8'))).files
    : null,
  current,
  init,
  update,
});
if (r.write)
  writeFileSync(
    baselinePath,
    `${JSON.stringify({ $description: DESCRIPTION, total: total(r.write), files: r.write }, null, 2)}\n`
  );
for (const line of r.out) console.log(line);
for (const line of r.err) console.error(line);
process.exit(r.exit);
