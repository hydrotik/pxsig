// test-layer: process — what is checked is how a call ends when the engine process exits, is killed, hangs or closes its output, which only a real child process does
/**
 * engine-run.test.mjs — every engine call ends, however the engine does. A stand-in engine (a node
 * script named `pxsig`, as lib/spawn.mjs allows) exits in the middle of a request, is killed,
 * hangs, or closes its output and keeps running: the case of an engine whose exit is never
 * reported, which used to hold `pxsig check` for hours. The one-shot call (`runEngine`, the
 * check's) and both long-lived `pxsig serve` clients (integrity's `rustAffected`, the server's
 * `startEngine`) each settle with the reason.
 *
 *   node --test packages/pxsig/test/engine-run.test.mjs
 */
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  ENGINE_TIMEOUT_MS,
  engineFault,
  engineTimeoutMs,
  runEngine,
} from '../src/lib/engine-run.mjs';
import { rustAffected } from '../src/lib/integrity.mjs';
import { startEngine } from '../src/serve/engine.mjs';
import { skipOn } from './strict.mjs';

const skip = skipOn('the stand-in engine is a script');
const root = mkdtempSync(join(tmpdir(), 'pxsig-engine-run-'));
test.after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;

/**
 * A stand-in engine: `body` runs as a node script, under the engine's name.
 * @param {string} body
 */
function fake(body) {
  const dir = join(root, String(++n));
  mkdirSync(dir);
  const bin = join(dir, 'pxsig');
  writeFileSync(bin, `#!/usr/bin/env node\nconst fs = require('node:fs');\n${body}\n`);
  chmodSync(bin, 0o755);
  return bin;
}
const HANG = 'setInterval(() => {}, 1 << 30);';
// Reads one request, then does `then`.
const onRequest = (/** @type {string} */ then) =>
  `require('node:readline').createInterface({ input: process.stdin }).once('line', () => { ${then} });`;
// A stand-in for every lost-exit case: the output ends, the process does not.
const CLOSE_OUTPUT = 'fs.closeSync(1); fs.closeSync(2);';

test('engineTimeoutMs: a positive PXSIG_ENGINE_TIMEOUT_MS, else 30 minutes', () => {
  assert.equal(ENGINE_TIMEOUT_MS, 30 * 60_000);
  assert.equal(engineTimeoutMs({}), ENGINE_TIMEOUT_MS);
  assert.equal(engineTimeoutMs({ PXSIG_ENGINE_TIMEOUT_MS: '90000' }), 90_000);
  for (const v of ['0', '-5', 'soon', ''])
    assert.equal(engineTimeoutMs({ PXSIG_ENGINE_TIMEOUT_MS: v }), ENGINE_TIMEOUT_MS, v);
});

test('engineFault: an error or a signal is a fault; an exit status is the caller’s', () => {
  const r = { stdout: '', stderr: '', status: null, signal: null, error: null };
  assert.equal(engineFault(['trim'], { ...r, status: 1 }), null);
  assert.equal(
    engineFault(['check'], { ...r, signal: 'SIGABRT', stderr: 'panicked\n' }),
    'pxsig check was ended by SIGABRT: panicked'
  );
  assert.equal(
    engineFault(['report'], { ...r, error: new Error('spawn pxsig ENOENT') }),
    'pxsig report did not finish: spawn pxsig ENOENT'
  );
});

test('runEngine: output and status of an engine that exits', { skip }, async () => {
  const r = await runEngine(
    fake('process.stdout.write("{}"); process.stderr.write("e"); process.exit(1);'),
    ['check']
  );
  assert.deepEqual(r, { stdout: '{}', stderr: 'e', status: 1, signal: null, error: null });
});

test('runEngine: an engine killed by a signal reports the signal', { skip }, async () => {
  const r = await runEngine(fake('process.kill(process.pid, "SIGKILL");'), ['check']);
  assert.equal(r.status, null);
  assert.equal(r.signal, 'SIGKILL');
  assert.match(String(engineFault(['check'], r)), /^pxsig check was ended by SIGKILL$/);
});

test('runEngine: an engine still running at the deadline is killed', { skip }, async () => {
  const t = performance.now();
  const r = await runEngine(fake(HANG), ['compare'], { timeoutMs: 300 });
  assert.ok(performance.now() - t < 10_000);
  assert.equal(r.error?.code, 'ETIMEDOUT');
  assert.match(
    String(engineFault(['compare'], r)),
    /^pxsig compare did not finish: still running after 300 ms, killed \(PXSIG_ENGINE_TIMEOUT_MS sets the limit\)$/
  );
});

test(
  'runEngine: output ended and no exit reported within the grace is a fault, not a hang',
  { skip },
  async () => {
    const r = await runEngine(
      fake(`process.stdout.write('{"partial"'); ${CLOSE_OUTPUT} ${HANG}`),
      ['trim'],
      {
        graceMs: 200,
      }
    );
    assert.equal(r.error?.code, 'EXITLOST');
    assert.equal(r.stdout, '{"partial"');
    assert.match(
      String(engineFault(['trim'], r)),
      /closed its output, but its exit was not reported within 200 ms; killed/
    );
  }
);

test('runEngine: more output than maxBuffer is killed', { skip }, async () => {
  const r = await runEngine(fake(`process.stdout.write('x'.repeat(4096)); ${HANG}`), ['report'], {
    maxBuffer: 1024,
  });
  assert.equal(r.error?.code, 'ENOBUFS');
});

test('runEngine: an engine that cannot start is an error', { skip }, async () => {
  const r = await runEngine(join(root, 'nowhere', 'pxsig'), ['check']);
  assert.equal(r.error?.code, 'ENOENT');
  assert.match(String(engineFault(['check'], r)), /^pxsig check did not finish: /);
});

/**
 * One request to each `pxsig serve` client, on the stand-in engine `bin`.
 * @param {string} bin
 * @returns {Promise<unknown>[]}
 */
function bothClients(bin) {
  const ctx = /** @type {Parameters<typeof rustAffected>[0]} */ (
    /** @type {unknown} */ ({ rustBin: bin, repoRoot: root, manifestPath: join(root, 'm.json') })
  );
  const traced = /** @type {NonNullable<ReturnType<typeof rustAffected>>} */ (rustAffected(ctx));
  const server = startEngine(root, bin);
  return [traced.affected('src/a.tsx'), server.rust('ping', {})];
}

test(
  'serve clients: an engine that exits mid-request rejects it with its exit code',
  { skip },
  async () => {
    for (const p of bothClients(fake(onRequest('process.exit(3);'))))
      await assert.rejects(p, /^Error: pxsig serve exited \(3\)$/);
  }
);

test(
  'serve clients: an engine killed mid-request rejects it with the signal',
  { skip },
  async () => {
    for (const p of bothClients(fake(onRequest('process.kill(process.pid, "SIGKILL");'))))
      await assert.rejects(p, /^Error: pxsig serve exited \(SIGKILL\)$/);
  }
);

test(
  'serve clients: a request rejected before its caller awaits it is no unhandled rejection',
  { skip, timeout: 20_000 },
  async () => {
    /** @type {unknown[]} */
    const unhandled = [];
    const on = (/** @type {unknown} */ e) => unhandled.push(e);
    process.on('unhandledRejection', on);
    try {
      const requests = bothClients(fake(onRequest('process.exit(3);')));
      // Not awaited until both have been rejected, and a turn has passed for node to report them.
      await new Promise((r) => setTimeout(r, 1500));
      assert.deepEqual(unhandled, []);
      for (const p of requests) await assert.rejects(p, /^Error: pxsig serve exited \(3\)$/);
    } finally {
      process.off('unhandledRejection', on);
    }
  }
);

test(
  'serve clients: an engine that closes its output and runs on is killed, the request rejected',
  { skip, timeout: 20_000 },
  async () => {
    for (const p of bothClients(fake(onRequest(`${CLOSE_OUTPUT} ${HANG}`))))
      await assert.rejects(
        p,
        /closed its output, but its exit was not reported within 2 s; killed/
      );
  }
);

test(
  'the server’s client: an engine that cannot start rejects the request, nothing is thrown',
  { skip },
  async () => {
    // integrity's client starts nothing when the binary is missing (null: the folder rule instead).
    await assert.rejects(
      startEngine(root, join(root, 'nowhere', 'pxsig')).rust('ping', {}),
      /ENOENT/
    );
  }
);
