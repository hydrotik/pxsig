// test-layer: unit — the packet queue and its bound are plain promises; the jobs here are stand-ins
/**
 * packets-settled.test.mjs — how long the server's stop() waits for packet jobs
 * (serve/rejections.mjs `packetsSettled`): until every job queued, and every job queued meanwhile,
 * has finished, but never longer than its bound, so a git or engine call that does not answer
 * cannot hold a Ctrl+C.
 *
 *   node --test packages/pxsig/test/packets-settled.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packetsLater, packetsSettled, SETTLE_MS } from '../src/serve/rejections.mjs';

/** A project whose lock is held and whose reports/ is git-ignored, as packetsLater reads it. */
const project = () =>
  /** @type {import('../src/serve/projects.mjs').ProjectState} */ (
    /** @type {unknown} */ ({ name: 'p', lock: { check: () => true }, integrity: { setup: [] } })
  );
const srv = /** @type {import('../src/types/serve.js').ServeContext} */ (
  /** @type {unknown} */ ({ rust: async () => ({}), broadcast() {} })
);

test('a project with no packet job is settled at once', async () => {
  assert.equal(await packetsSettled(project(), 10), true);
});

test('stop waits for a job, and for one queued while it waits', async () => {
  const S = project();
  /** @type {string[]} */
  const done = [];
  const later = (/** @type {string} */ name, /** @type {number} */ ms) =>
    packetsLater(srv, S, async () => {
      await new Promise((r) => setTimeout(r, ms));
      done.push(name);
      return [];
    });
  void later('first', 30);
  setTimeout(() => void later('second', 30), 10);
  assert.equal(await packetsSettled(S, 2000), true);
  assert.deepEqual(done, ['first', 'second']);
});

test('a job that never finishes is left behind after the bound', async () => {
  const S = project();
  void packetsLater(srv, S, () => new Promise(() => {}));
  const t0 = Date.now();
  assert.equal(await packetsSettled(S, 50), false);
  assert.ok(Date.now() - t0 < 1000, `waited ${Date.now() - t0} ms`);
  assert.ok(SETTLE_MS <= 5000, `the default bound is a few seconds: ${SETTLE_MS} ms`);
});
