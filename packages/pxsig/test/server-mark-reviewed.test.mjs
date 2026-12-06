// test-layer: process — the route runs in the server, which the fixture's store and engine back.
/**
 * server-mark-reviewed.test.mjs — "Mark reviewed" on the server (src/serve/review.mjs
 * `markReviewed`): a passing baseline no person approved, reviewed as it is. It logs one line
 * (`kind: review`, `before` = `after`) and writes no baseline or snapshot; it refuses other bytes
 * than the page showed, an entry that does not pass, and one already reviewed; its undo voids it;
 * an assistant cannot clear it, and the guard keeps it a person's decision.
 *
 *   node --test packages/pxsig/test/server-mark-reviewed.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { paths, readLog, sha256 } from '../src/lib/approvals.mjs';
import { AGENT_DECISIONS, DECISIONS } from '../src/lib/guard.mjs';
import { reviewState } from '../src/lib/integrity/unreviewed.mjs';
import { findWorkspace } from '../src/lib/workspace.mjs';
import { createPxsigServer } from '../src/serve/create.mjs';
import { review } from '../src/serve/review.mjs';
import { fixture } from './fixture.mjs';

/**
 * @param {Promise<unknown>} p
 * @param {number} status
 * @param {RegExp} said
 */
const refused = (p, status, said) =>
  assert.rejects(p, (e) => {
    assert.equal(/** @type {{ status?: number }} */ (e).status, status);
    assert.match(/** @type {Error} */ (e).message, said);
    return true;
  });

test('the guard: mark-reviewed is a decision, and not an assistant’s', () => {
  assert.ok(DECISIONS.has('mark-reviewed'));
  assert.ok(!AGENT_DECISIONS.has('mark-reviewed'));
});

test('mark reviewed: one log line over the bytes shown, nothing written; refusals; undo', async (t) => {
  const f = fixture({ t });
  const app = createPxsigServer({
    ws: findWorkspace({ cwd: f.repo }),
    flags: {},
    port: 0,
    open: false,
  });
  try {
    await app.start();
    const { srv } = app;
    const S = [...srv.states.values()][0];
    await S.integrityDone;
    const { P, manifest } = S;
    const entry = (/** @type {string} */ id) =>
      /** @type {import('../src/types.js').ManifestEntry} */ (
        manifest.stories.find((e) => e.id === id)
      );
    const id = f.ids.ok;
    const sig = paths(P, entry(id)).sig;
    const hash = /** @type {string} */ (sha256(sig));
    const bytes = readFileSync(sig);
    const meta = { via: 'dashboard', sha256: hash };
    const ofId = () => readLog(P).filter((l) => l.id === id);
    assert.equal(reviewState(ofId(), hash).reviewed, false, 'no line: unreviewed');

    await refused(
      review(srv, S, 'mark-reviewed', id, { ...meta, sha256: 'f'.repeat(64) }),
      409,
      /changed since it was shown/
    );
    await refused(
      review(srv, S, 'mark-reviewed', id, { via: 'dashboard' }),
      409,
      /changed since it was shown/
    );
    const changed = f.ids.changed;
    await refused(
      review(srv, S, 'mark-reviewed', changed, {
        via: 'dashboard',
        sha256: /** @type {string} */ (sha256(paths(P, entry(changed)).sig)),
      }),
      409,
      /does not pass its last check/
    );
    assert.equal(ofId().length, 0, 'a refusal logs nothing');

    const done = await review(srv, S, 'mark-reviewed', id, meta);
    assert.equal(done?.state, 'reviewed');
    const [mark] = ofId();
    assert.equal(mark.kind, 'review');
    assert.equal(mark.via, 'dashboard');
    assert.equal(mark.before, hash);
    assert.equal(mark.after, hash);
    assert.equal(mark.agent, undefined);
    assert.deepEqual(readFileSync(sig), bytes, 'the baseline is not written');
    assert.ok(
      !existsSync(P.store.history) || !readdirSync(P.store.history).includes(mark.batch),
      'no snapshot'
    );
    assert.equal(reviewState(ofId(), hash).reviewed, true);
    await refused(review(srv, S, 'mark-reviewed', id, meta), 409, /already reviewed/);

    // An assistant cannot clear a person's review.
    await refused(
      review(srv, S, 'unreview', id, { via: 'mcp' }),
      403,
      /clearing a review needs a person/
    );

    // Undo: an undo line voids it; the baseline is still not written.
    await review(srv, S, 'unreview', id, { via: 'dashboard' });
    const undo = ofId().at(-1);
    assert.equal(undo?.batch, `${mark.batch}-undo`);
    assert.equal(undo?.kind, 'review');
    assert.deepEqual(undo?.undo, { in: 'dashboard', from: 'none' });
    assert.deepEqual(readFileSync(sig), bytes);
    assert.deepEqual(reviewState(ofId(), hash), { reviewed: false, new: false, by: 'unlogged' });
  } finally {
    await app.stop();
  }
});

test('approve refuses a passing entry: it would write the latest render over the baseline', async (t) => {
  const f = fixture({ t });
  const app = createPxsigServer({
    ws: findWorkspace({ cwd: f.repo }),
    flags: {},
    port: 0,
    open: false,
  });
  try {
    await app.start();
    const { srv } = app;
    const S = [...srv.states.values()][0];
    await S.integrityDone;
    const e = /** @type {import('../src/types.js').ManifestEntry} */ (
      S.manifest.stories.find((x) => x.id === f.ids.ok)
    );
    const sig = paths(S.P, e).sig;
    const bytes = readFileSync(sig);
    await refused(
      review(srv, S, 'approve', f.ids.ok, { via: 'dashboard' }),
      409,
      /passes: nothing to approve/
    );
    assert.deepEqual(readFileSync(sig), bytes, 'the baseline is not written');
    assert.equal(readLog(S.P).filter((l) => l.id === f.ids.ok).length, 0, 'nothing logged');
  } finally {
    await app.stop();
  }
});
