// test-layer: process — the decisions run in the server's own code (serve/review.mjs, serve/a11y.mjs, serve/routes.mjs), which starts the engine
/**
 * server-decision-guards.test.mjs — what the server refuses so that nobody's decision is erased or
 * forged. An assistant (`via: mcp`) never overrides a person's decision: its notes never push a
 * person's reason out of an open rejection, so it can never clear that rejection, and it may not
 * reject over a person's approval or accept, which a later unreview of its rejection would erase.
 * An undo refuses a baseline changed since its logged approval. A repair that writes baseline
 * files needs a person. An approval's `kind` is one `pxsig approve apply` sends; a rule that is
 * not a rule id never means every rule. A person's own decisions work as before. Calls the
 * server's decision functions in process, as the routes do after the guard (lib/guard.mjs) has set
 * `via`, and the routes over HTTP where the request's own fields are the subject.
 *
 *   node --test packages/pxsig/test/server-decision-guards.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { KEEP } from '../src/lib/rejections.mjs';
import { findWorkspace } from '../src/lib/workspace.mjs';
import { a11yReview } from '../src/serve/a11y.mjs';
import { createPxsigServer } from '../src/serve/create.mjs';
import { review } from '../src/serve/review.mjs';
import {
  linkCookie,
  NEEDS_LINK_CODE,
  NEEDS_PERSON_REPAIR,
  NEEDS_REPAIR_LINK,
} from '../src/lib/guard.mjs';
import { fixture } from './fixture.mjs';
import { raw } from './guard-helpers.mjs';

/** @typedef {ReturnType<typeof fixture>} Fixture */

/**
 * A started server on the fixture, its one project, and the store files the test reads.
 * @param {Fixture} f
 */
async function start(f) {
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
  /** @param {string} name */
  const read = (name) => JSON.parse(readFileSync(join(f.px, name), 'utf8'));
  const port = Number(new URL(/** @type {string} */ (srv.url)).port);
  /**
   * A POST to the server's route `action`, with `headers`.
   * @param {string} action
   * @param {unknown} body
   * @param {Record<string, string>} [headers]
   */
  const post = (action, body, headers = {}) =>
    raw(port, { method: 'POST', path: `/__pxsig/${action}`, headers, body });
  // The server made both tokens when it started.
  const cli = { 'x-pxsig-token': /** @type {string} */ (srv.tokens.cli) };
  const mcp = { 'x-pxsig-token': /** @type {string} */ (srv.tokens.mcp) };
  // A page opened with the dashboard link: the cookie its ticket was traded for.
  const cookie = `${linkCookie(port)}=${srv.links.redeem(srv.links.mint())}`;
  const own = `http://127.0.0.1:${port}`;
  const dashboard = { origin: own, 'sec-fetch-site': 'same-origin', cookie };
  return { app, srv, S, read, post, cli, mcp, port, cookie, dashboard };
}

/**
 * Asserts the promise is refused with a 403 whose message starts with `start`.
 * @param {Promise<unknown>} p
 * @param {RegExp} start
 */
const refused = (p, start) =>
  assert.rejects(p, (e) => {
    assert.equal(/** @type {{ status?: number }} */ (e).status, 403);
    assert.match(/** @type {Error} */ (e).message, start);
    return true;
  });

test("an assistant's notes never push out a person's rejection, so it cannot clear it", async (t) => {
  const f = fixture({ t });
  const { app, srv, S, read } = await start(f);
  try {
    const id = f.ids.changed;
    await review(srv, S, 'reject', id, { via: 'dashboard', note: 'too tight' });
    for (let i = 0; i < KEEP + 5; i++)
      await review(srv, S, 'reject', id, { via: 'mcp', note: `checked ${i}` });
    const open = () => read('reports/rejections.json').visual[id];
    assert.equal(open().notes.length, KEEP);
    assert.deepEqual([open().via, open().note, open().person], ['dashboard', 'too tight', true]);
    assert.deepEqual(
      [read('reports/review.json')[id].via, read('reports/review.json')[id].note],
      ['dashboard', 'too tight'],
      "the person's reason leads"
    );
    await refused(
      review(srv, S, 'unreview', id, { via: 'mcp' }),
      /^clearing a person's rejection needs a person: use the dashboard$/
    );
    assert.equal(read('reports/review.json')[id].state, 'rejected');
    assert.ok(open(), 'the rejection stays open');

    // A person's unreview still clears it.
    assert.equal(await review(srv, S, 'unreview', id, { via: 'dashboard' }), null);
    assert.equal(read('reports/review.json')[id], undefined);
    assert.equal(open(), undefined);
  } finally {
    await app.stop();
  }
});

test("an assistant may not reject over a person's approval or accept; a person may", async (t) => {
  const f = fixture({ t });
  const a = f.ids.a11y;
  const checkPath = join(f.px, 'reports', 'check.json');
  const check = JSON.parse(readFileSync(checkPath, 'utf8'));
  check.rows.find((/** @type {{ id: string }} */ r) => r.id === a).a11y = {
    violations: [{ id: 'color-contrast', impact: 'serious', help: 'x', nodes: 1, targets: [] }],
    new: 1,
    baseline: [],
  };
  writeFileSync(checkPath, JSON.stringify(check));
  const { app, srv, S, read } = await start(f);
  try {
    const id = f.ids.changed;
    await review(srv, S, 'approve', id, { via: 'dashboard' });
    const approved = read('reports/review.json')[id];
    assert.equal(approved.state, 'approved');
    await refused(
      review(srv, S, 'reject', id, { via: 'mcp', note: 'looks off' }),
      /^rejecting an approval needs a person: use the dashboard$/
    );
    assert.deepEqual(read('reports/review.json')[id], approved, 'the approval stands');
    const row = () =>
      read('reports/check.json').rows.find((/** @type {{ id: string }} */ r) => r.id === id);
    assert.ok(row().approved, 'the check row is still approved');
    assert.ok(!existsSync(join(f.px, 'reports', 'rejections.json')), 'no rejection opened');

    await a11yReview(srv, S, 'a11y-accept', a, { via: 'dashboard' });
    const accepted = read('reports/a11y-review.json')[a];
    assert.equal(accepted.state, 'accepted');
    await refused(
      a11yReview(srv, S, 'a11y-reject', a, { via: 'mcp' }),
      /^rejecting an accept needs a person: use the dashboard$/
    );
    assert.deepEqual(
      read('reports/a11y-review.json')[a],
      accepted,
      'the accept and its undo stand'
    );
    assert.deepEqual(read('a11y.json')[a], ['color-contrast']);

    // A person rejects over their own approval as before.
    const r = await review(srv, S, 'reject', id, { via: 'dashboard', note: 'no' });
    assert.equal(/** @type {{ state: string }} */ (r).state, 'rejected');
  } finally {
    await app.stop();
  }
});

test('an undo refuses a baseline changed since its approval: 409, the file kept', async (t) => {
  const f = fixture({ t });
  const { app, srv, S, read } = await start(f);
  try {
    const id = f.ids.changed;
    await review(srv, S, 'approve', id, { via: 'dashboard' });
    const changed = Buffer.concat([readFileSync(f.sig(id)), Buffer.from([0])]);
    writeFileSync(f.sig(id), changed);
    await assert.rejects(review(srv, S, 'unreview', id, { via: 'dashboard' }), (e) => {
      assert.equal(/** @type {{ status?: number }} */ (e).status, 409);
      assert.equal(
        /** @type {Error} */ (e).message,
        `cannot undo ${id}: the baseline changed after this batch: not restoring it`
      );
      return true;
    });
    assert.deepEqual(readFileSync(f.sig(id)), changed, 'the changed baseline is left in place');
    assert.equal(read('reports/review.json')[id].state, 'approved');
  } finally {
    await app.stop();
  }
});

test('a repair that writes baseline files needs a person: the link or the CLI token', async (t) => {
  const f = fixture({ t });
  const { app, post, cli, mcp, port } = await start(f);
  try {
    const id = f.ids.restorable;
    const body = { apply: true, only: ['restore-baseline-image'] };
    const own = `http://127.0.0.1:${port}`;
    for (const [
      headers,
      error,
    ] of /** @type {[Record<string, string>, Record<string, string>][]} */ ([
      [{}, { error: NEEDS_PERSON_REPAIR }],
      [mcp, { error: NEEDS_PERSON_REPAIR }],
      [
        { origin: own, 'sec-fetch-site': 'same-origin' },
        { error: NEEDS_REPAIR_LINK, code: NEEDS_LINK_CODE },
      ],
      [{ origin: 'http://127.0.0.1:1', 'sec-fetch-site': 'same-site' }, { error: 'cross-origin' }],
    ])) {
      const r = await post('repair', body, headers);
      assert.equal(r.status, 403, r.text);
      assert.deepEqual(r.json(), error);
      assert.ok(!f.hasBaseImage(id), 'nothing written');
    }
    // Planned without a person: the step is there, blocked, saying who runs it.
    const plan = await post('repair', { only: ['restore-baseline-image'] });
    assert.equal(plan.status, 200, plan.text);
    // `POST /__pxsig/repair`'s answer (docs/server.md).
    const { steps } =
      /** @type {{ plan: { steps: { action: string, blocked: string | null }[] } }} */ (
        /** @type {unknown} */ (plan.json())
      ).plan;
    assert.deepEqual(
      steps.map((s) => [s.action, s.blocked]),
      [['restore-baseline-image', NEEDS_PERSON_REPAIR]]
    );
    // A page of the server's own without the link is told about the link.
    const page = await post(
      'repair',
      { only: ['restore-baseline-image'] },
      { origin: own, 'sec-fetch-site': 'same-origin' }
    );
    assert.deepEqual(
      /** @type {{ plan: { steps: { blocked: string | null }[] } }} */ (
        /** @type {unknown} */ (page.json())
      ).plan.steps.map((s) => s.blocked),
      [NEEDS_REPAIR_LINK]
    );
    // The CLI's token (a person at a terminal): it runs.
    const ok = await post('repair', body, cli);
    assert.equal(ok.status, 200, ok.text);
    assert.ok(f.hasBaseImage(id), 'restored');
  } finally {
    await app.stop();
  }
});

test("an approval's kind is one `pxsig approve apply` sends; an unaccept's rule is one rule", async (t) => {
  const f = fixture({ t });
  const a = f.ids.a11y;
  const checkPath = join(f.px, 'reports', 'check.json');
  const check = JSON.parse(readFileSync(checkPath, 'utf8'));
  check.rows.find((/** @type {{ id: string }} */ r) => r.id === a).a11y = {
    violations: [{ id: 'color-contrast', impact: 'serious', help: 'x', nodes: 1, targets: [] }],
    new: 1,
    baseline: [],
  };
  writeFileSync(checkPath, JSON.stringify(check));
  const { app, read, post, cli } = await start(f);
  try {
    const id = f.ids.changed;
    for (const kind of ['record-repair', 'environment', 'review', 7]) {
      const r = await post('approve', { id, kind }, cli);
      assert.equal(r.status, 400, `${kind}: ${r.text}`);
      assert.deepEqual(r.json(), { error: 'kind is colour, shape, masks or none' });
    }
    assert.ok(!existsSync(join(f.px, 'approvals.ndjson')), 'nothing approved');
    const ok = await post('approve', { id, kind: 'shape' }, cli);
    assert.equal(ok.status, 200, ok.text);
    const line = readFileSync(join(f.px, 'approvals.ndjson'), 'utf8').trim().split('\n').at(-1);
    assert.equal(JSON.parse(/** @type {string} */ (line)).kind, 'shape');

    assert.equal((await post('a11y-accept', { id: a }, cli)).status, 200);
    for (const rule of ['@@', '', 3]) {
      const r = await post('a11y-unaccept', { id: a, rule }, cli);
      assert.equal(r.status, 400, `${JSON.stringify(rule)}: ${r.text}`);
      assert.deepEqual(r.json(), { error: 'bad rule' });
    }
    assert.deepEqual(read('a11y.json')[a], ['color-contrast'], 'every rule stays accepted');
    const one = await post('a11y-unaccept', { id: a, rule: 'color-contrast' }, cli);
    assert.equal(one.status, 200, one.text);
    assert.deepEqual(read('a11y.json')[a], []);
  } finally {
    await app.stop();
  }
});

test("a project's Storybook origin, even with the link's cookie, may only ask for a check", async (t) => {
  const f = fixture({ t });
  const { app, post, cookie, dashboard } = await start(f);
  try {
    const id = f.ids.restorable;
    // 127.0.0.1:1 is the fixture's Storybook: the same site as the server, so its pages get the cookie.
    const sb = { origin: 'http://127.0.0.1:1', 'sec-fetch-site': 'same-site', cookie };
    const repair = await post('repair', { apply: true, only: ['restore-baseline-image'] }, sb);
    assert.equal(repair.status, 403, repair.text);
    assert.ok(!f.hasBaseImage(id), 'nothing written');
    for (const action of ['react/analyse', 'check/cancel', 'approve']) {
      const r = await post(action, { id: f.ids.changed }, sb);
      assert.equal(r.status, 403, `${action}: ${r.text}`);
    }
    const check = await post('check', { ids: [f.ids.ok] }, sb);
    assert.equal(check.status, 202, check.text);
    // The dashboard's own page with the cookie: a person.
    const ok = await post('repair', { apply: true, only: ['restore-baseline-image'] }, dashboard);
    assert.equal(ok.status, 200, ok.text);
    assert.ok(f.hasBaseImage(id), 'restored');
  } finally {
    await app.stop();
  }
});
