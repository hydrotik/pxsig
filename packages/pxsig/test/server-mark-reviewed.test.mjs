// test-layer: process — the route runs in the server, which the fixture's store and engine back.
/**
 * server-mark-reviewed.test.mjs — "Mark reviewed" on the server (src/serve/review.mjs
 * `markReviewed`): a passing baseline no person approved, reviewed as it is. It logs one line
 * (`kind: review`, `before` = `after`) and writes no baseline or snapshot; it refuses other bytes
 * than the page showed, an entry that does not pass, and one already reviewed; its undo voids it;
 * an assistant cannot clear it, and the guard keeps it a person's decision. Over HTTP it needs the
 * dashboard link's cookie on the server's own origin or the CLI's token, as every decision does
 * (lib/guard.mjs); an assistant may not reject over it; two at once run one after the other
 * (serve/serialise.mjs), so the second finds it reviewed; a blocked entry is refused
 * (server-blocked-decisions.test.mjs).
 *
 *   node --test packages/pxsig/test/server-mark-reviewed.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { paths, readLog, sha256File } from '../src/lib/approvals.mjs';
import { AGENT_DECISIONS, DECISIONS, linkCookie } from '../src/lib/guard.mjs';
import { reviewState } from '../src/lib/integrity/unreviewed.mjs';
import { findWorkspace } from '../src/lib/workspace.mjs';
import { createPxsigServer } from '../src/serve/create.mjs';
import { review } from '../src/serve/review.mjs';
import { fixture } from './fixture.mjs';
import { raw } from './guard-helpers.mjs';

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

/**
 * Says in check.json that the last check compared each entry's baseline as it is now (the
 * engine's `baselineSha256`; the fixture's rows predate it).
 * @param {import('../src/serve/projects.mjs').ProjectState} S
 * @param {string[]} ids
 */
function compared(S, ids) {
  const report = JSON.parse(readFileSync(S.checkPath, 'utf8'));
  for (const r of report.rows)
    if (ids.includes(r.id)) {
      const e = S.manifest.stories.find((x) => x.id === r.id);
      r.baselineSha256 = sha256File(
        paths(S.P, /** @type {import('../src/types.js').ManifestEntry} */ (e)).sig
      );
    }
  writeFileSync(S.checkPath, JSON.stringify(report));
}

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
    const hash = /** @type {string} */ (sha256File(sig));
    const bytes = readFileSync(sig);
    const meta = { via: 'dashboard', sha256: hash };
    const ofId = () => readLog(P).filter((l) => l.id === id);
    assert.equal(reviewState(ofId(), hash).reviewed, false, 'no line: unreviewed');
    compared(S, [id]);

    await refused(
      review(srv, S, 'mark-reviewed', id, { ...meta, sha256: 'f'.repeat(64) }),
      409,
      /changed since it was shown/
    );
    await refused(
      review(srv, S, 'mark-reviewed', id, { via: 'dashboard' }),
      400,
      /^sha256 required$/
    );
    const changed = f.ids.changed;
    await refused(
      review(srv, S, 'mark-reviewed', changed, {
        via: 'dashboard',
        sha256: /** @type {string} */ (sha256File(paths(P, entry(changed)).sig)),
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

/**
 * A started server on a fresh fixture: its project, and the baseline sha256 of an entry.
 * @param {import('node:test').TestContext} t
 */
async function started(t) {
  const f = fixture({ t });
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
  compared(S, [f.ids.ok, f.ids.drift]);
  const hash = (/** @type {string} */ id) =>
    /** @type {string} */ (
      sha256File(
        paths(
          S.P,
          /** @type {import('../src/types.js').ManifestEntry} */ (
            S.manifest.stories.find((e) => e.id === id)
          )
        ).sig
      )
    );
  const lines = (/** @type {string} */ id) => readLog(S.P).filter((l) => l.id === id);
  return { f, app, srv, S, hash, lines };
}

test('over HTTP: the link on its own origin or the CLI token; never the MCP, a script or Storybook', async (t) => {
  const { f, app, srv, hash, lines } = await started(t);
  try {
    const port = Number(new URL(/** @type {string} */ (srv.url)).port);
    const cookie = `${linkCookie(port)}=${srv.links.redeem(srv.links.mint())}`;
    const own = { origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin', cookie };
    /**
     * @param {string} id
     * @param {Record<string, string>} headers
     */
    const post = (id, headers) =>
      raw(port, {
        method: 'POST',
        path: '/__pxsig/mark-reviewed',
        headers,
        body: { id, sha256: hash(id) },
      });
    const id = f.ids.ok;
    // 127.0.0.1:1 is the fixture's Storybook: the same site, so its pages carry the cookie.
    const storybook = { origin: 'http://127.0.0.1:1', 'sec-fetch-site': 'same-site', cookie };
    for (const [who, headers] of /** @type {[string, Record<string, string>][]} */ ([
      ['no token', {}],
      ['the MCP token', { 'x-pxsig-token': /** @type {string} */ (srv.tokens.mcp) }],
      ['a Storybook page with the cookie', storybook],
      ['the cookie from another site', { ...own, origin: 'http://evil.test' }],
    ])) {
      const r = await post(id, headers);
      assert.equal(r.status, 403, `${who}: ${r.text}`);
    }
    assert.equal(lines(id).length, 0, 'a refusal logs nothing');
    const r = await post(id, own);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(
      lines(id).map((l) => [l.kind, l.via]),
      [['review', 'dashboard']]
    );
    const other = f.ids.drift;
    const c = await post(other, { 'x-pxsig-token': /** @type {string} */ (srv.tokens.cli) });
    assert.equal(c.status, 200, c.text);
    assert.deepEqual(
      lines(other).map((l) => [l.kind, l.via]),
      [['review', 'cli']]
    );
  } finally {
    await app.stop();
  }
});

test("an assistant may not reject over a person's review; a person may", async (t) => {
  const { f, app, srv, S, hash } = await started(t);
  try {
    const id = f.ids.ok;
    const marked = await review(srv, S, 'mark-reviewed', id, {
      via: 'dashboard',
      sha256: hash(id),
    });
    await refused(
      review(srv, S, 'reject', id, { via: 'mcp', note: 'looks off' }),
      403,
      /^rejecting a review needs a person: use the dashboard$/
    );
    const rv = JSON.parse(readFileSync(S.reviewPath, 'utf8'));
    assert.deepEqual(rv[id], marked, 'the review stands');
    const r = await review(srv, S, 'reject', id, { via: 'dashboard', note: 'no' });
    assert.equal(r?.state, 'rejected');
  } finally {
    await app.stop();
  }
});

test('two at once run in turn: the second finds the bytes reviewed, one line is logged', async (t) => {
  const { f, app, srv, S, hash, lines } = await started(t);
  try {
    const id = f.ids.ok;
    const meta = { via: 'dashboard', sha256: hash(id) };
    const both = await Promise.allSettled([
      review(srv, S, 'mark-reviewed', id, meta),
      review(srv, S, 'mark-reviewed', id, meta),
    ]);
    assert.deepEqual(
      both.map((x) => x.status),
      ['fulfilled', 'rejected']
    );
    const why = /** @type {PromiseRejectedResult} */ (both[1]).reason;
    assert.equal(why.status, 409);
    assert.match(why.message, /already reviewed/);
    assert.equal(lines(id).length, 1);
  } finally {
    await app.stop();
  }
});

test('bytes the last check did not compare are refused: re-check first', async (t) => {
  const { f, app, srv, S, hash, lines } = await started(t);
  try {
    const id = f.ids.ok;
    const sig = f.sig(id);
    // Written since the check, outside pxsig (an assistant, a git pull): the row still passes.
    writeFileSync(sig, Buffer.concat([readFileSync(sig), Buffer.from([0])]));
    await refused(
      review(srv, S, 'mark-reviewed', id, { via: 'dashboard', sha256: hash(id) }),
      409,
      /its last check did not compare this baseline .*; re-check it first$/
    );
    // A row from an engine that recorded no bytes (before 0.7.8): refused the same way.
    const other = f.ids.drift;
    const report = JSON.parse(readFileSync(S.checkPath, 'utf8'));
    delete report.rows.find((/** @type {{ id: string }} */ r) => r.id === other).baselineSha256;
    writeFileSync(S.checkPath, JSON.stringify(report));
    await refused(
      review(srv, S, 'mark-reviewed', other, { via: 'dashboard', sha256: hash(other) }),
      409,
      /re-check it first$/
    );
    assert.equal(lines(id).length + lines(other).length, 0, 'nothing logged');
  } finally {
    await app.stop();
  }
});

test('refused while the entry is being checked or queued, as approve is', async (t) => {
  const { f, app, srv, S, hash, lines } = await started(t);
  try {
    const id = f.ids.ok;
    const busy = () =>
      refused(
        review(srv, S, 'mark-reviewed', id, { via: 'dashboard', sha256: hash(id) }),
        409,
        new RegExp(`^${id} is being re-checked; mark it once the check finishes$`)
      );
    S.queued.add(id);
    await busy();
    S.queued.delete(id);
    const was = S.checking;
    S.checking = new Set([id]);
    await busy();
    S.checking = was;
    assert.equal(lines(id).length, 0);
    assert.equal(
      (await review(srv, S, 'mark-reviewed', id, { via: 'dashboard', sha256: hash(id) }))?.state,
      'reviewed'
    );
  } finally {
    await app.stop();
  }
});

test('a baseline written while the review is under way is not logged as reviewed', async (t) => {
  const { f, app, srv, S, hash, lines } = await started(t);
  try {
    const id = f.ids.ok;
    const shown = hash(id);
    const p = review(srv, S, 'mark-reviewed', id, { via: 'dashboard', sha256: shown });
    // The review is under way (it asks git for HEAD): a write lands now, as a repair could.
    await new Promise((ok) => setImmediate(ok));
    const sig = f.sig(id);
    writeFileSync(sig, Buffer.concat([readFileSync(sig), Buffer.from([0])]));
    const status = await p.then(
      () => 200,
      (/** @type {Error & { status?: number }} */ e) => e.status
    );
    // Logged only over the bytes the page showed, or refused: never over the bytes written since.
    for (const l of lines(id)) assert.equal(l.after, shown, 'a review of bytes nobody saw');
    assert.equal(status, 409, 'refused: its baseline changed since it was shown');
  } finally {
    await app.stop();
  }
});

test('refused over another decision: the rejection stays, open and in review.json', async (t) => {
  const { f, app, srv, S, hash, lines } = await started(t);
  try {
    const id = f.ids.ok;
    await review(srv, S, 'reject', id, { via: 'dashboard', note: 'off by a pixel' });
    await refused(
      review(srv, S, 'mark-reviewed', id, { via: 'dashboard', sha256: hash(id) }),
      409,
      new RegExp(`^${id} has a decision \\(rejected\\): undo it first$`)
    );
    assert.equal(JSON.parse(readFileSync(S.reviewPath, 'utf8'))[id].state, 'rejected');
    const open = JSON.parse(readFileSync(join(S.P.store.reports, 'rejections.json'), 'utf8'));
    assert.ok(open.visual[id], 'the rejection stays open');
    assert.equal(lines(id).length, 0, 'nothing logged');
  } finally {
    await app.stop();
  }
});

test('a pass only on a retry is refused: its render is the failed first one', async (t) => {
  const { f, app, srv, S, hash, lines } = await started(t);
  try {
    const id = f.ids.ok;
    const report = JSON.parse(readFileSync(S.checkPath, 'utf8'));
    Object.assign(
      report.rows.find((/** @type {{ id: string }} */ r) => r.id === id),
      { flaky: true, retry: { attempt: 1 } }
    );
    writeFileSync(S.checkPath, JSON.stringify(report));
    await refused(
      review(srv, S, 'mark-reviewed', id, { via: 'dashboard', sha256: hash(id) }),
      409,
      new RegExp(`^${id} passed only on a retry: re-check it first$`)
    );
    assert.equal(lines(id).length, 0);
  } finally {
    await app.stop();
  }
});

test('another process writing between the check and the line: the line logs the bytes checked', async (t) => {
  const { f, app, srv, S, hash, lines } = await started(t);
  try {
    const id = f.ids.ok;
    const shown = hash(id);
    const sig = f.sig(id);
    // The approval log's path is read after the bytes are checked (markReviewed's readLog): the
    // write lands there, as an editor or a git pull could at any moment.
    const store = S.P.store;
    const path = store.approvals;
    let written = false;
    Object.defineProperty(store, 'approvals', {
      configurable: true,
      get() {
        const stack = String(new Error().stack);
        if (!written && stack.includes('markReviewed') && stack.includes('readLog')) {
          written = true;
          writeFileSync(sig, Buffer.concat([readFileSync(sig), Buffer.from([0])]));
        }
        return path;
      },
    });
    await review(srv, S, 'mark-reviewed', id, { via: 'dashboard', sha256: shown });
    assert.ok(written, 'the write landed between the check and the line');
    const [line] = lines(id);
    assert.equal(line.after, shown, 'the bytes checked, not the bytes written since');
    assert.equal(reviewState(lines(id), hash(id)).reviewed, false, 'the new bytes: unreviewed');
  } finally {
    await app.stop();
  }
});
