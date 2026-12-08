/**
 * check-held-server.test.mjs — `pxsig_check` (and the CLI's quick check) when this workspace's
 * server holds the store but does not answer where the tool looks (PXSIG_URL names another
 * address), or takes the lock between the tool's look and check.mjs's, and a repair's re-check
 * the same way: each runs check.mjs with `--retries 1` and the hand-off marker (lib/lock.mjs
 * HANDOFF_ENV), and check.mjs hands the run to the server named by the lock, dropping `--retries`
 * and noting strict env from the config or the environment rather than refusing them
 * (check/via-server.mjs).
 *
 *   node --test packages/pxsig/test/check-held-server.test.mjs
 *
 * Needs the Rust binary (check.mjs refuses without it).
 */
// test-layer: process — the tool starts check.mjs, and the hand-off to the lock's server happens
// in that process.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { defaultHooks } from '../src/lib/repair/apply.mjs';
import { tools } from '../src/tools/index.mjs';
import { fixture, hasRust, rustBin } from './fixture.mjs';
import { skipUnless } from './strict.mjs';

/**
 * Run `pxsig_check` (or a repair's re-check, `repair`) on one entry with a stand-in server that
 * holds the store. `when`: the lock is there before the tool looks (`before`), or written as the
 * tool starts check.mjs (`spawn`: the tool saw no holder, check.mjs finds one). `strict`: strict
 * env from PXSIG_STRICT_ENV=1 (`env`) or `env.strict` in the config (`config`). `many`: the
 * server's rows hold 30 more changed entries and it names 8 it did not check, so the log runs
 * past the 25 lines `log` keeps.
 * @param {import('node:test').TestContext} t
 * @param {'before' | 'spawn'} when
 * @param {{ strict?: 'env' | 'config' | null, repair?: boolean, many?: boolean }} [o]
 */
async function heldCheck(t, when, { strict = null, repair = false, many = false } = {}) {
  const f = fixture({ t });
  const extra = many ? Array.from({ length: 30 }, (_, n) => `extra-${n}--story`) : [];
  if (many) {
    const path = join(f.px, 'reports', 'check.json');
    const report = JSON.parse(readFileSync(path, 'utf8'));
    report.rows.push(
      ...extra.map((id) => ({
        ...report.rows[0],
        id,
        story: id,
        pass: false,
        reasons: ['changed'],
      }))
    );
    writeFileSync(path, JSON.stringify(report));
  }
  if (strict === 'config') {
    const cfg = join(f.repo, 'pxsig.config.json');
    writeFileSync(
      cfg,
      JSON.stringify({ ...JSON.parse(readFileSync(cfg, 'utf8')), env: { strict: true } })
    );
  }
  /** @type {Record<string, any>[]} */
  const posted = [];
  const srv = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/__pxsig/check') {
        const b = JSON.parse(body);
        posted.push(b);
        // With `many`, also names some it did not check: more lines between note and tail.
        const skipped = extra
          .slice(0, many ? 8 : 0)
          .map((name) => ({ name, why: 'not in the index' }));
        return res.end(JSON.stringify({ queued: [...b.ids, ...extra], skipped }));
      }
      res.end(JSON.stringify({ running: false, queued: 0 }));
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(null)));
  t.after(() => srv.close());
  const url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (srv.address()).port}`;
  // This process holds the lock as the server (live pid, this host), at the stand-in's address.
  const hold = () =>
    writeFileSync(
      join(f.px, 'reports', '.lock'),
      `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), host: hostname(), holder: 'serve', command: 'pxsig serve', url })}\n`
    );
  if (when === 'before') hold();
  const saved = { ...process.env };
  const cwd = process.cwd();
  // PXSIG_URL names a closed port: the tool sees no server and runs check.mjs itself.
  // PXSIG_DEBUG=spawn: lib/spawn.mjs prints each start on stderr just before it starts it.
  Object.assign(process.env, f.env, {
    PXSIG_URL: 'http://127.0.0.1:1',
    PXSIG_BIN: rustBin,
    PXSIG_WORKSPACE: '',
    PXSIG_DEBUG: 'spawn',
    ...(strict === 'env' ? { PXSIG_STRICT_ENV: '1' } : {}),
  });
  process.chdir(f.repo);
  const write = process.stderr.write;
  /** @type {string[]} */
  const starts = [];
  process.stderr.write = /** @type {typeof write} */ (
    (/** @type {string | Uint8Array} */ chunk, /** @type {any[]} */ ...rest) => {
      const line = String(chunk);
      if (line.startsWith('[spawn]') && line.includes('check.mjs')) {
        starts.push(line);
        if (when === 'spawn') hold();
      }
      return write.call(process.stderr, chunk, ...rest);
    }
  );
  t.after(() => {
    process.stderr.write = write;
    process.chdir(cwd);
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  });
  const tool = /** @type {{ run: (a: object) => Promise<Record<string, unknown>> }} */ (
    /** @type {unknown} */ (tools.find((x) => x.name === 'pxsig_check'))
  );
  const out = repair
    ? await defaultHooks(f.ctx, { serverUrl: 'http://127.0.0.1:1' }).recheck([f.ids.ok])
    : await tool.run({ project: 'fixture', ids: [f.ids.ok] });
  assert.equal(starts.length, 1, 'check.mjs was started');
  assert.match(starts[0], / --retries 1( |\n)/, 'as in 0.7.7');
  // A refusal would have thrown (check.mjs exit 2): what each caller answers.
  if (repair) assert.deepEqual(out, { via: 'check.mjs' });
  else {
    const log = String(/** @type {{ log?: unknown }} */ (out).log);
    const said = {
      env: '[check] env: strict env (`PXSIG_STRICT_ENV`) is not applied beside the server',
      config: '[check] env: strict env (`env.strict`) is not applied beside the server',
    };
    if (strict) assert.ok(log.includes(said[strict]), log);
    else assert.doesNotMatch(log, /\[check\] env:/);
    // Past the cut: the note is printed again after the result lines.
    if (many) assert.equal((log.match(/ {2}CHANGED /g) ?? []).length, 20, log);
  }
  assert.equal(posted.length, 1, JSON.stringify(out));
  assert.deepEqual(posted[0].ids, [f.ids.ok]);
  assert.equal(posted[0].via, 'check');
}

const skip = skipUnless(hasRust, 'Rust binary not built');

for (const strict of /** @type {const} */ ([null, 'env', 'config'])) {
  const env =
    strict === 'env' ? ', with PXSIG_STRICT_ENV=1' : strict === 'config' ? ', with env.strict' : '';
  test(`a server that holds the store but is not at PXSIG_URL gets the run${env}`, { skip }, (t) =>
    heldCheck(t, 'before', { strict })
  );
  test(
    `a server that takes the lock after the tool looked, before check.mjs reads it, gets the run${env}`,
    { skip },
    (t) => heldCheck(t, 'spawn', { strict })
  );
  if (strict)
    test(`the note stays in the log's last lines after many changed entries${env}`, { skip }, (t) =>
      heldCheck(t, 'before', { strict, many: true })
    );
  test(
    `a repair's re-check hands the run to the server that holds the store${env}`,
    { skip },
    (t) => heldCheck(t, 'before', { strict, repair: true })
  );
}
