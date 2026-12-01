// test-layer: process — the recorder runs in a Node process of its own and counts what that
// process starts; only a real process can show it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const recorder = pathToFileURL(join(root, 'scripts', 'lib', 'test-layers-record.mjs')).href;

/**
 * Runs `code` as a test file inside the repository with the recorder loaded, and returns the
 * records it wrote.
 * @param {string} code
 * @param {Record<string, string>} [env]
 */
function run(code, env = {}) {
  const records = mkdtempSync(join(tmpdir(), 'test-layers-'));
  const file = join(root, 'scripts', `.tmp-${process.pid}-${Date.now()}.test.mjs`);
  writeFileSync(file, code);
  try {
    const clean = { ...process.env };
    delete clean.TEST_LAYERS_FILE;
    execFileSync(process.execPath, [`--import=${recorder}`, file], {
      env: { ...clean, TEST_LAYERS_DIR: records, ...env },
      stdio: 'pipe',
    });
    return {
      name: `scripts/${file.split(/[\\/]/).pop()}`,
      records: readdirSync(records).map((n) => JSON.parse(readFileSync(join(records, n), 'utf8'))),
    };
  } finally {
    rmSync(file, { force: true });
    rmSync(records, { recursive: true, force: true });
  }
}

test('a test file that starts nothing records in process, with its time', () => {
  const { name, records } = run('let x = 0; for (let i = 0; i < 1e5; i++) x += i;');
  assert.equal(records.length, 1);
  assert.deepEqual(
    { ...records[0], ms: 0 },
    {
      file: name,
      top: true,
      processes: 0,
      browsers: 0,
      ms: 0,
    }
  );
  assert.ok(records[0].ms >= 0);
});

test('a process started through a named import counts, and its child records for the same file', () => {
  const { name, records } = run(
    `import { execFileSync } from 'node:child_process';
     execFileSync(process.execPath, ['-e', '0']);`,
    { NODE_OPTIONS: `--import=${recorder}` }
  );
  const top = records.find((x) => x.top);
  assert.equal(top.file, name);
  assert.equal(top.processes, 1);
  assert.equal(top.browsers, 0);
  const child = records.find((x) => !x.top);
  assert.equal(child?.file, name, 'the child counts for the test file that started it');
});

test('a command named as a browser counts as a browser; nothing is recorded without the folder', () => {
  const { records } = run(
    `import cp from 'node:child_process';
     try { cp.spawnSync('/nonexistent/chrome-headless-shell', []); } catch {}`
  );
  assert.equal(records[0].browsers, 1);
  assert.equal(records[0].processes, 0);
  assert.deepEqual(run('0', { TEST_LAYERS_DIR: '' }).records, []);
});
