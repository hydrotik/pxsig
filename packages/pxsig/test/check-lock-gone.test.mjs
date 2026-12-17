/**
 * check-lock-gone.test.mjs — a full check that found the store lock held when it started (so its
 * run manifest went to a temporary folder, check/setup.mjs) and took the lock after all (the holder
 * went away): it writes the run manifest into the store's .run/ (replacing one there) and runs on
 * that, so a story it registers is checked, and under --update written and logged; the temporary
 * folder is gone, and the check ends with the signal listeners of one that found no lock held. And
 * writeBaselines logs an id as written only when the engine wrote it (in the run manifest, and its
 * .psig there).
 *
 *   node --test packages/pxsig/test/check-lock-gone.test.mjs
 *
 * Needs the Rust binary and Chromium.
 */
// test-layer: browser — the lock is read in setup and taken in prepare, in the check's process, and
// what follows is the engine's run: registering a story reads it in a browser, and the checks and
// the --update render it, on the run manifest the check switched to.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { wrote } from '../src/check/steps.mjs';
import { writeBaselines } from '../src/check/write-baselines.mjs';
import { detectAgent } from '../src/lib/agents.mjs';
import { fixture, rustBin } from './fixture.mjs';
import { fakeStorybook, needs, rowsOf, src } from './server-helpers.mjs';

/**
 * Run check.mjs with the lock held by this (live) process until the check makes its temporary run
 * folder: a preload removes the lock file then, as a holder that exits would. Its TTYs say a
 * person is at the terminal (for --update). Answers the exit code, the log and that folder.
 * @param {ReturnType<typeof fixture>} f
 * @param {string[]} args
 * @param {string} [input]
 * @param {boolean} [hold] hold the lock at setup (else: none held)
 */
async function gone(f, args, input = '', hold = true) {
  const lock = join(f.px, 'reports', '.lock');
  if (hold)
    writeFileSync(
      lock,
      `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), host: hostname(), holder: 'check', command: 'pxsig check' })}\n`
    );
  const seen = join(f.repo, 'run-dir.txt');
  const preload = join(f.repo, 'lock-gone.mjs');
  writeFileSync(
    preload,
    `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
process.stdin.isTTY = true;
process.stdout.isTTY = true;
const real = fs.mkdtempSync;
fs.mkdtempSync = (prefix, ...rest) => {
  const dir = real(prefix, ...rest);
  if (String(prefix).includes('pxsig-run-')) {
    fs.writeFileSync(${JSON.stringify(seen)}, dir);
    fs.rmSync(${JSON.stringify(lock)}, { force: true });
  }
  return dir;
};
syncBuiltinESMExports();
// The signal listeners still on at the end (setup.mjs adds some for the temporary folder; prepare
// takes them off once it is gone).
process.once('exit', () =>
  fs.writeFileSync(${JSON.stringify(seen)} + '.listeners', String(process.listenerCount('SIGTERM')))
);
`
  );
  /** @type {Record<string, string | undefined>} */
  const env = {
    ...f.env,
    PXSIG_BIN: rustBin,
    PXSIG_WORKSPACE: '',
    PXSIG_URL: 'http://127.0.0.1:1',
  };
  delete env.CI;
  for (let a = detectAgent(env); a; a = detectAgent(env)) delete env[a.variable];
  /** @type {{ code: number | null, log: string }} */
  const out = await new Promise((ok) => {
    const p = spawn(
      process.execPath,
      ['--import', pathToFileURL(preload).href, join(src, 'check.mjs'), ...args],
      { cwd: f.repo, env }
    );
    let log = '';
    p.stdout.on('data', (d) => (log += d));
    p.stderr.on('data', (d) => (log += d));
    p.stdin.end(input);
    p.on('exit', (code) => ok({ code, log }));
  });
  const listeners = Number(readFileSync(`${seen}.listeners`, 'utf8'));
  return { ...out, dir: existsSync(seen) ? readFileSync(seen, 'utf8') : null, listeners };
}

/** @param {ReturnType<typeof fixture>} f */
async function withStorybook(f) {
  const sb = await fakeStorybook(f.index.stories);
  const cfgPath = join(f.repo, 'pxsig.config.json');
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
  writeFileSync(cfgPath, JSON.stringify({ ...cfg, storybook: { url: sb.url } }, null, 2));
  return sb;
}

test(
  'a holder gone before the lock is taken: a story the check registers is checked',
  { skip: needs },
  async (t) => {
    const f = fixture({ t });
    const sb = await withStorybook(f);
    t.after(() => sb.close());
    const id = f.ids.unregistered;
    const r = await gone(f, ['--only', id, '--retries', '0', '--no-a11y']);
    assert.ok(r.dir, `the check found the lock held at setup:\n${r.log}`);
    assert.equal(r.code, 1, r.log);
    assert.match(r.log, /\[check\] registered /);
    const row = rowsOf(f).find((/** @type {{ id: string }} */ x) => x.id === id);
    assert.equal(row?.new, true, r.log);
    // The run manifest the engine read is the store's, with the new entry; the folder is gone.
    const run = JSON.parse(readFileSync(join(f.px, 'reports', '.run', 'manifest.json'), 'utf8'));
    assert.ok(run.stories.some((/** @type {{ id: string }} */ e) => e.id === id));
    assert.equal(existsSync(String(r.dir)), false);
  }
);

test(
  'the same with --update: the new entry gets its .psig and is logged',
  { skip: needs },
  async (t) => {
    const f = fixture({ t });
    const sb = await withStorybook(f);
    t.after(() => sb.close());
    const id = f.ids.unregistered;
    const r = await gone(
      f,
      ['--update', '--only', id, '--retries', '0', '--no-a11y'],
      'UPDATE 1 BASELINES\n'
    );
    assert.ok(r.dir, `the check found the lock held at setup:\n${r.log}`);
    assert.equal(r.code, 0, r.log);
    const m = JSON.parse(readFileSync(join(f.px, 'manifest.json'), 'utf8'));
    const e = m.stories.find((/** @type {{ id: string }} */ x) => x.id === id);
    assert.ok(e?.sig && existsSync(join(f.repo, e.sig)), r.log);
    const log = readFileSync(join(f.px, 'approvals.ndjson'), 'utf8');
    assert.ok(log.includes(`"id":"${id}"`), log);
    assert.equal(existsSync(String(r.dir)), false);
  }
);

test(
  'a holder gone before the lock is taken: a registered entry runs on a rewritten .run/, the folder and its listeners gone',
  { skip: needs },
  async (t) => {
    const f = fixture({ t });
    const sb = await withStorybook(f);
    t.after(() => sb.close());
    const run = join(f.px, 'reports', '.run', 'manifest.json');
    mkdirSync(dirname(run), { recursive: true });
    writeFileSync(run, '{"stale":true}\n');
    const r = await gone(f, ['--only', f.ids.ok, '--retries', '0', '--no-a11y']);
    assert.ok(r.dir, `the check found the lock held at setup:\n${r.log}`);
    assert.ok([0, 1].includes(/** @type {number} */ (r.code)), r.log);
    const now = JSON.parse(readFileSync(run, 'utf8'));
    assert.ok(
      now.stories?.some((/** @type {{ id: string }} */ e) => e.id === f.ids.ok),
      r.log
    );
    assert.equal(existsSync(String(r.dir)), false);
    // The same check with no lock held at setup: the same signal listeners at the end.
    const base = fixture({ t });
    const sb2 = await withStorybook(base);
    t.after(() => sb2.close());
    rmSync(join(base.px, 'reports', '.lock'), { force: true });
    const plain = await gone(
      base,
      ['--only', base.ids.ok, '--retries', '0', '--no-a11y'],
      '',
      false
    );
    assert.equal(plain.dir, null, plain.log);
    assert.equal(r.listeners, plain.listeners, `${r.log}\n---\n${plain.log}`);
  }
);

test('writeBaselines logs an id as written only when the engine wrote it', async (t) => {
  const f = fixture({ t });
  const P = f.ctx.project;
  const runPath = join(f.px, 'reports', '.run', 'manifest.json');
  mkdirSync(dirname(runPath), { recursive: true });
  const inRun = f.manifest.stories[0];
  writeFileSync(runPath, JSON.stringify({ stories: [inRun] }));
  // Not in the run manifest: the engine skips it, here with an old .psig of it in place.
  const e = { ...inRun, id: 'missing--entry', sig: '.pxsig/baselines/missing--entry.psig' };
  mkdirSync(join(f.repo, '.pxsig', 'baselines'), { recursive: true });
  writeFileSync(join(f.repo, e.sig), 'an old baseline');
  const engine = () =>
    JSON.stringify({
      summary: { stories: 0, failed: 0, elapsedMs: 1 },
      errors: [],
      failedIds: [],
      masksChanged: [],
    });
  const { res, written } = await writeBaselines({
    P,
    engine,
    runPath,
    pngDir: join(f.px, 'reports', 'latest'),
    onlyFile: join(f.px, 'reports', '.only.json'),
    entries: [e],
    ids: [e.id],
    current: {},
    via: 'cli',
  });
  assert.deepEqual(written, []);
  assert.deepEqual(res.failedIds, [e.id]);
  assert.deepEqual(res.errors, [`${e.id}: not written`]);
  assert.deepEqual(wrote(res.summary), ['Wrote 0 baselines · 1 failed', false]);
  const log = join(f.px, 'approvals.ndjson');
  assert.ok(!existsSync(log) || !readFileSync(log, 'utf8').includes(e.id));
});
