#!/usr/bin/env node
/**
 * check-test-layers.mjs — the test-layer census, and a ratchet: a test file may not run above the
 * layer scripts/test-layers-baseline.json records for it, unless it says why (scripts/lib/
 * test-layers.mjs, CONTRIBUTING.md "Test layers").
 *
 * The records come from a test run with the recorder loaded:
 *   TEST_LAYERS_DIR=<dir> NODE_OPTIONS="--import=<repo>/scripts/lib/test-layers-record.mjs" pnpm test
 * Only the files that run are checked, so each CI job checks the suites it ran.
 *
 * Usage:
 *   node scripts/check-test-layers.mjs <dir>            exit 0 no file ran above its layer, 1 otherwise
 *   node scripts/check-test-layers.mjs <dir> --report   the census as Markdown (exit 0)
 *   node scripts/check-test-layers.mjs <dir> --update   lower the baseline to what ran; never raises
 *   node scripts/check-test-layers.mjs <dir> --init     record what ran (first run only)
 * Exit 2: a usage error, or no records in <dir>.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flags } from './lib/flags.mjs';
import { aggregate, declared, failures, lowered, report } from './lib/test-layers.mjs';
/** @import { LayerBaseline, LayerRecord } from './lib/test-layers.mjs' */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = join(root, 'scripts', 'test-layers-baseline.json');
const DESCRIPTION =
  'Test files that start a process or a browser, at the layer they ran at. Such a file may not ' +
  'run higher, and no other file may run above in process unless it has a `test-layer: <layer> — ' +
  '<reason>` line. Lower with `node scripts/check-test-layers.mjs <dir> --update` in its own ' +
  'commit. See scripts/check-test-layers.mjs.';
const MODES = /** @type {const} */ (['report', 'update', 'init']);
const usage = `[test-layers] usage: check-test-layers.mjs <dir> [${MODES.map((m) => `--${m}`).join(' | ')}]`;

const { values, positionals: dirs } = flags(
  process.argv.slice(2),
  Object.fromEntries(MODES.map((m) => [m, { type: /** @type {const} */ ('boolean') }])),
  usage,
  { positionals: true }
);
const mode = MODES.filter((m) => values[m]).map((m) => `--${m}`);
if (dirs.length !== 1 || mode.length > 1) {
  console.error(usage);
  process.exit(2);
}
const dir = dirs[0];

/** @type {LayerRecord[]} */
const records = [];
for (const name of existsSync(dir) ? readdirSync(dir) : []) {
  if (!name.endsWith('.json')) continue;
  try {
    records.push(/** @type {LayerRecord} */ (JSON.parse(readFileSync(join(dir, name), 'utf8'))));
  } catch {
    // A record cut short by a killed process: the test file's other records still count.
  }
}
if (!records.length) {
  console.error(`[test-layers] no records in ${dir}: was the run started with the recorder?`);
  process.exit(2);
}
const observed = aggregate(records);

if (mode[0] === '--report') {
  process.stdout.write(report(observed));
  process.exit(0);
}

/** @param {LayerBaseline['files']} files */
const save = (files) =>
  writeFileSync(baselinePath, `${JSON.stringify({ $description: DESCRIPTION, files }, null, 2)}\n`);

if (mode[0] === '--init') {
  if (existsSync(baselinePath)) {
    console.error('[test-layers] the baseline exists: --update lowers it, nothing raises it');
    process.exit(1);
  }
  save(
    Object.fromEntries(
      [...observed]
        .filter(([, o]) => o.layer !== 'in-process')
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([file, o]) => [file, o.layer])
    )
  );
  console.log(`[test-layers] recorded ${baselinePath}`);
  process.exit(0);
}

const baseline = /** @type {LayerBaseline} */ (JSON.parse(readFileSync(baselinePath, 'utf8')));

if (mode[0] === '--update') {
  const files = lowered(observed, baseline.files, (f) => existsSync(join(root, f)));
  const was = Object.keys(baseline.files).length;
  save(files);
  console.log(`[test-layers] baseline ${was} → ${Object.keys(files).length} file(s)`);
  process.exit(0);
}

const failed = failures(observed, baseline.files, (f) => {
  try {
    return declared(readFileSync(join(root, f), 'utf8'));
  } catch {
    return null;
  }
});
for (const f of failed)
  console.error(
    `[test-layers] ✗ ${f.file} started a ${f.layer === 'browser' ? 'browser' : 'process'} ` +
      `(may run ${f.allowed}). Test the behaviour at the lowest layer that can observe it, or add ` +
      `a line \`// test-layer: ${f.layer} — <why no lower layer can see it>\`.`
  );
const lower = [...observed].filter(([file, o]) => {
  const was = baseline.files[file];
  return was && o.layer !== was && (o.layer === 'in-process' || was === 'browser');
});
if (lower.length)
  console.log(
    `[test-layers] ${lower.length} file(s) now run lower than recorded: lower the baseline with --update in its own commit`
  );
console.log(
  `[test-layers] ${observed.size} test file(s) checked: ${failed.length ? `${failed.length} above their layer` : 'ok'}`
);
process.exit(failed.length ? 1 : 0);
