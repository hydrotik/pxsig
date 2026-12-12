// test-layer: process — what is checked is which processes outlive a stop: the engine is the Rust binary the server starts
/**
 * serve-stop.test.mjs — a stopped server holds no process. The engine refuses a call after kill()
 * instead of starting again, and stop() waits for a reject's packet (written after its answer)
 * before it lets go of the lock and the engine. Work still running after an in-process server
 * stopped used to start an engine that nothing killed: the test file's process never ended, and
 * on Windows the workspace folder, the engine's working folder, stayed busy.
 *
 *   node --test packages/pxsig/test/serve-stop.test.mjs
 */
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { readRejections } from '../src/lib/rejections.mjs';
import { findWorkspace } from '../src/lib/workspace.mjs';
import { createPxsigServer } from '../src/serve/create.mjs';
import { startEngine } from '../src/serve/engine.mjs';
import { review } from '../src/serve/review.mjs';
import { fixture, hasRust, rustBin } from './fixture.mjs';
import { children, noChildLeft } from './leftover.mjs';

const noRust = hasRust ? false : 'needs the Rust engine (cargo build --release)';

test('the engine refuses a call after kill() and starts nothing', { skip: noRust }, async () => {
  const engine = startEngine(tmpdir(), rustBin);
  await engine.rust('ping', {});
  assert.equal(children(), 1);
  engine.kill();
  // Once the engine has exited, a call used to start a new one.
  await noChildLeft('kill()');
  await assert.rejects(engine.rust('ping', {}), /^Error: pxsig serve stopped: ping not sent$/);
  assert.equal(children(), 0, 'no engine started');
});

test("stop() waits for a reject's packet, then no engine is left", { skip: noRust }, async (t) => {
  const f = fixture({ t });
  const app = createPxsigServer({
    ws: findWorkspace({ cwd: f.repo }),
    flags: {},
    port: 0,
    open: false,
  });
  await app.start();
  const S = [...app.srv.states.values()][0];
  await S.integrityDone;
  const id = f.ids.changed;
  // A rejection with a note: its packet is written after the answer (serve/rejections.mjs).
  await review(app.srv, S, 'reject', id, { via: 'mcp', note: 'off' });
  await app.stop();
  const open = readRejections(S.P).visual[id];
  assert.ok(open.packet || open.packetError, `the packet job finished: ${JSON.stringify(open)}`);
  await noChildLeft('stop()');
  await assert.rejects(app.srv.rust('ping', {}), /stopped/);
  await assert.rejects(app.srv.trace('affected', { manifest: '', root: '', files: [] }), /stopped/);
  assert.equal(children(), 0, 'no engine started');
});
