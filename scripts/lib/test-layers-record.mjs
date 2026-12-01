/**
 * test-layers-record.mjs — records, per test file, the layer it ran at: in process, a process
 * started, or a browser started. Loaded into every Node process of a test run through NODE_OPTIONS
 * (`--import`), and only when TEST_LAYERS_DIR names a folder; otherwise it does nothing.
 *
 * A process whose script is a test file (`*.test.mjs`, `node --test` starts one per file) owns the
 * run, and passes its path on in TEST_LAYERS_FILE, so a CLI it spawns that starts a browser counts
 * for that test file. Each process writes one JSON file into TEST_LAYERS_DIR as it exits:
 * `{ file, top, processes, browsers, ms }`. Neither variable starts with PXSIG_: the pxsig suite's
 * hermetic preload drops those.
 *
 * What it sees: child_process calls (spawn, spawnSync, execFile, execFileSync, exec, execSync,
 * fork), Playwright's browser launch among them. A browser is a command whose name is a browser's.
 * Workers and in-process servers are in process. scripts/check-test-layers.mjs reads the folder.
 */
import childProcess from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.env.TEST_LAYERS_DIR;
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEST_FILE = /\.test\.(?:mjs|cjs|js|ts|tsx)$/;
const BROWSER = /chrom|headless_shell|msedge|firefox|webkit/i;

/** @param {string} script */
const ownPath = (script) => relative(root, script).split(sep).join('/');

const script = process.argv[1] ?? '';
const inherited = process.env.TEST_LAYERS_FILE;
const top = !inherited && TEST_FILE.test(script) && !ownPath(script).startsWith('..');
const file = inherited || (top ? ownPath(script) : '');

if (dir && file) {
  if (top) process.env.TEST_LAYERS_FILE = file;
  const started = performance.now();
  let processes = 0;
  let browsers = 0;
  /** @param {unknown} command */
  const count = (command) => {
    if (typeof command === 'string' && BROWSER.test(basename(command.split(' ')[0]))) browsers += 1;
    else processes += 1;
  };
  for (const name of /** @type {const} */ ([
    'spawn',
    'spawnSync',
    'execFile',
    'execFileSync',
    'exec',
    'execSync',
    'fork',
  ])) {
    const original = /** @type {(...a: unknown[]) => unknown} */ (childProcess[name]);
    /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (childProcess))[name] =
      function (/** @type {unknown[]} */ ...args) {
        count(args[0]);
        return original.apply(this, args);
      };
  }
  syncBuiltinESMExports();
  process.on('exit', () => {
    try {
      mkdirSync(dir, { recursive: true });
      const record = {
        file,
        top,
        processes,
        browsers,
        ms: top ? Math.round(performance.now() - started) : 0,
      };
      writeFileSync(join(dir, `${process.pid}-${Date.now()}.json`), JSON.stringify(record));
    } catch {
      // A census must never fail the run it observes.
    }
  });
}
