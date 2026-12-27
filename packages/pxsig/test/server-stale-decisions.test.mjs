// test-layer: process — the decisions run in the server's own code (serve/review.mjs), whose approval starts the engine
/**
 * server-stale-decisions.test.mjs — a decision the entry's check row no longer bears out
 * (lib/kept-decisions.mjs `holdsIn`: a check brought in since, against other bytes) decides
 * nothing in the server either: it does not stop an assistant's reject as a person's approval
 * would, and an undo does not restore the baseline from before it over the one on disk now. A new
 * decision records the row it was made on: the manifest (`suite`), and the row's render and
 * baseline hashes (`render`, `baseline`). Calls the server's functions in process, as the routes
 * do after the guard has set `via`.
 *
 *   node --test packages/pxsig/test/server-stale-decisions.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { paths, sha256File } from '../src/lib/approvals.mjs';
import { findWorkspace } from '../src/lib/workspace.mjs';
import { createPxsigServer } from '../src/serve/create.mjs';
import { readCurrentReview } from '../src/lib/kept-decisions.mjs';
import { review } from '../src/serve/review.mjs';
import { a11yReview } from '../src/serve/a11y.mjs';
import { fixture, hasRust } from './fixture.mjs';
import { skipUnless } from './strict.mjs';

const skip = skipUnless(hasRust, 'Rust binary not built');

/**
 * Change one row of the fixture's check.json.
 * @param {string} px the fixture's store
 * @param {string} id
 * @param {Record<string, unknown>} patch
 */
function setRow(px, id, patch) {
  const checkPath = join(px, 'reports', 'check.json');
  const check = JSON.parse(readFileSync(checkPath, 'utf8'));
  const rows = /** @type {Record<string, unknown>[]} */ (check.rows);
  const i = rows.findIndex((r) => r.id === id);
  rows[i] = { ...rows[i], ...patch };
  writeFileSync(checkPath, JSON.stringify(check));
}

/**
 * A started server on a fixture whose changed entry a person approved, after which another
 * branch's baseline was taken and a check of a new render against it brought in.
 * @param {import('node:test').TestContext} t
 */
async function approvedThenBroughtIn(t) {
  const f = fixture({ t });
  const id = f.ids.changed;
  setRow(f.px, id, { renderSha256: 'c'.repeat(64), baselineSha256: 'f'.repeat(64) });
  const app = createPxsigServer({
    ws: findWorkspace({ cwd: f.repo }),
    flags: {},
    port: 0,
    open: false,
  });
  await app.start();
  const { srv } = app;
  const S = [...srv.states.values()][0];
  await S.integrityDone;
  await review(srv, S, 'approve', id, { via: 'dashboard' });
  const approval = JSON.parse(readFileSync(join(f.px, 'reports', 'review.json'), 'utf8'))[id];
  const sig = paths(
    S.P,
    /** @type {any} */ (S.manifest.stories.find((e) => e.id === id))
  ).sig;
  writeFileSync(sig, 'the baseline taken from main');
  setRow(f.px, id, {
    pass: false,
    changed: true,
    approved: undefined,
    renderSha256: 'd'.repeat(64),
    baselineSha256: sha256File(sig),
    checkedAt: new Date(Date.now() + 60_000).toISOString(),
  });
  return { app, srv, S, id, sig, approval };
}

test('a new decision records the row it was made on', { skip }, async (t) => {
  const { app, approval } = await approvedThenBroughtIn(t);
  try {
    assert.equal(approval.render, 'c'.repeat(64));
    assert.equal(approval.baseline, 'f'.repeat(64), 'the baseline its row compared');
    assert.equal(approval.suite, null, "made in the project's manifest");
  } finally {
    await app.stop();
  }
});

test(
  "a stale approval does not stop an assistant's reject of the new render",
  { skip },
  async (t) => {
    const { app, srv, S, id } = await approvedThenBroughtIn(t);
    try {
      const rejected = await review(srv, S, 'reject', id, { via: 'mcp' });
      assert.equal(rejected?.state, 'rejected');
      assert.equal(rejected?.render, 'd'.repeat(64), 'the render it was made on');
    } finally {
      await app.stop();
    }
  }
);

test('undoing a stale approval clears it and restores nothing', { skip }, async (t) => {
  const { app, srv, S, id, sig } = await approvedThenBroughtIn(t);
  try {
    const now = sha256File(sig);
    assert.equal(await review(srv, S, 'unreview', id, { via: 'dashboard' }), null);
    assert.equal(sha256File(sig), now, 'the baseline taken stays');
  } finally {
    await app.stop();
  }
});

test(
  "an assistant's reject over a person's rejection is dated when it is made",
  { skip },
  async (t) => {
    const f = fixture({ t });
    const id = f.ids.changed;
    const app = createPxsigServer({
      ws: findWorkspace({ cwd: f.repo }),
      flags: {},
      port: 0,
      open: false,
    });
    await app.start();
    const { srv } = app;
    const S = [...srv.states.values()][0];
    await S.integrityDone;
    try {
      const reports = join(f.px, 'reports');
      const before = Date.now();
      await review(srv, S, 'reject', id, { via: 'dashboard', note: 'the person says no' });
      await sleep(20);
      // Another manifest's report checks the entry between the two (pxsig check --suite dark).
      const rows = [
        {
          id,
          checkedAt: new Date().toISOString(),
          renderSha256: 'e'.repeat(64),
          baselineSha256: 'f'.repeat(64),
          pass: false,
          changed: true,
        },
      ];
      writeFileSync(join(reports, 'check-dark.json'), JSON.stringify({ rows }));
      await sleep(20);
      const again = await review(srv, S, 'reject', id, { via: 'mcp', note: 'still wrong' });
      assert.ok(Date.parse(String(again?.at)) > Date.parse(rows[0].checkedAt), 'dated now');
      assert.ok(Date.parse(String(again?.at)) > before);
      assert.equal(again?.via, 'dashboard', "the person's reason still leads");
      assert.equal(readCurrentReview(reports)[id]?.state, 'rejected', 'the new reject counts');
    } finally {
      await app.stop();
    }
  }
);

/**
 * A started server on a fixture whose changed entry a person accepted the violations of, after
 * which a check brought in found a violation off the accepted list.
 * @param {import('node:test').TestContext} t
 */
async function acceptedThenBroughtIn(t) {
  const f = fixture({ t });
  const id = f.ids.changed;
  const found = (/** @type {string[]} */ ids) => ({
    violations: ids.map((v) => ({ id: v, impact: 'serious', help: '', nodes: 1, targets: [] })),
  });
  setRow(f.px, id, { renderSha256: 'c'.repeat(64), a11y: found(['label']) });
  const app = createPxsigServer({
    ws: findWorkspace({ cwd: f.repo }),
    flags: {},
    port: 0,
    open: false,
  });
  await app.start();
  const { srv } = app;
  const S = [...srv.states.values()][0];
  await S.integrityDone;
  const accept = await a11yReview(srv, S, 'a11y-accept', id, { via: 'dashboard' });
  setRow(f.px, id, {
    renderSha256: 'd'.repeat(64),
    a11y: { ...found(['label', 'region']), new: 1 },
    checkedAt: new Date(Date.now() + 60_000).toISOString(),
  });
  return { app, srv, S, id, accept };
}

test('a new accessibility decision records the row it was made on', { skip }, async (t) => {
  const { app, accept } = await acceptedThenBroughtIn(t);
  try {
    assert.equal(accept?.render, 'c'.repeat(64));
    assert.deepEqual(accept?.found, ['label'], 'the violations it was made on');
    assert.equal(accept?.suite, null, "made in the project's manifest");
  } finally {
    await app.stop();
  }
});

test(
  "a stale accept does not stop an assistant's reject of the new render",
  { skip },
  async (t) => {
    const { app, srv, S, id } = await acceptedThenBroughtIn(t);
    try {
      const rejected = await a11yReview(srv, S, 'a11y-reject', id, { via: 'mcp' });
      assert.equal(rejected?.state, 'rejected');
      assert.equal(rejected?.render, 'd'.repeat(64), 'the render it was made on');
    } finally {
      await app.stop();
    }
  }
);

test('undoing a stale accept clears it and leaves the accepted list', { skip }, async (t) => {
  const { app, srv, S, id } = await acceptedThenBroughtIn(t);
  try {
    assert.equal(await a11yReview(srv, S, 'a11y-unreview', id, { via: 'dashboard' }), null);
    assert.deepEqual(JSON.parse(readFileSync(S.P.store.a11y, 'utf8'))[id], ['label']);
  } finally {
    await app.stop();
  }
});
