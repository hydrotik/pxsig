// test-layer: process — the checks and decisions run in the server's own code (serve/checks.mjs, serve/review.mjs, serve/a11y.mjs), which starts the engine
/**
 * server-kept-decisions.test.mjs — what a server check does with a person's decisions, and the
 * order it takes beside them: it keeps an accept while a11y.json holds its list; it renders only
 * after the decisions already under way, and writes the review files after them, so an approval
 * awaiting its capture neither races the render nor writes back a record the check dropped. An
 * accept's undo recounts its row; an approval's or an accept's undo leaves an accepted list
 * changed since, and says so. A check without axe results keeps an accept. A review file that does
 * not parse is left untouched by a check. Calls the
 * server's functions in process, as the routes do after the guard has set `via`.
 *
 *   node --test packages/pxsig/test/server-kept-decisions.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { findWorkspace } from '../src/lib/workspace.mjs';
import { a11yReview } from '../src/serve/a11y.mjs';
import { LIST_LEFT, keepOnDisk } from '../src/lib/kept-decisions.mjs';
import { enqueue, keepDecisions } from '../src/serve/checks.mjs';
import { createPxsigServer } from '../src/serve/create.mjs';
import { review } from '../src/serve/review.mjs';
import { fixture } from './fixture.mjs';

/** @typedef {ReturnType<typeof fixture>} Fixture */

const violations = [{ id: 'color-contrast', impact: 'serious', help: 'x', nodes: 1, targets: [] }];

/**
 * A started server on the fixture, its one project, and a reader of the store's files.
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
  /**
   * A decision over HTTP with the CLI's token (a person at a terminal), and its JSON answer.
   * @param {string} action
   * @param {Record<string, unknown>} body
   * @returns {Promise<{ status: number, json: Record<string, any> }>}
   */
  const post = async (action, body) => {
    const r = await fetch(`${srv.url}/__pxsig/${action}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-pxsig-token': /** @type {string} */ (srv.tokens.cli),
      },
      body: JSON.stringify(body),
    });
    return { status: r.status, json: /** @type {Record<string, any>} */ (await r.json()) };
  };
  return { app, srv, S, read, post };
}

/**
 * Set the entry's row's axe results in the fixture's check.json.
 * @param {Fixture} f
 * @param {string} id
 * @param {Record<string, unknown>} a11y
 */
function setA11y(f, id, a11y) {
  const checkPath = join(f.px, 'reports', 'check.json');
  const check = JSON.parse(readFileSync(checkPath, 'utf8'));
  check.rows.find((/** @type {{ id: string }} */ r) => r.id === id).a11y = a11y;
  writeFileSync(checkPath, JSON.stringify(check));
}

/**
 * Asserts the promise is refused with a 403 whose message matches `start`.
 * @param {Promise<unknown>} p
 * @param {RegExp} start
 */
const refused = (p, start) =>
  assert.rejects(p, (e) => {
    assert.equal(/** @type {{ status?: number }} */ (e).status, 403);
    assert.match(/** @type {Error} */ (e).message, start);
    return true;
  });

test('an accept records the list it wrote; its undo after a check recounts the row', async (t) => {
  const f = fixture({ t });
  const a = f.ids.a11y;
  setA11y(f, a, { violations, new: 1, baseline: [] });
  const { app, srv, S, read } = await start(f);
  try {
    await a11yReview(srv, S, 'a11y-accept', a, { via: 'dashboard' });
    const accepted = read('reports/a11y-review.json')[a];
    assert.deepEqual([accepted.before, accepted.after], [null, ['color-contrast']]);
    // A check since the accept, which kept it: the row counted against the accepted list.
    setA11y(f, a, { violations, new: 0, baseline: ['color-contrast'] });
    await a11yReview(srv, S, 'a11y-unreview', a, { via: 'dashboard' });
    assert.equal(read('a11y.json')[a], undefined, 'the list before it');
    const row = read('reports/check.json').rows.find(
      (/** @type {{ id: string }} */ r) => r.id === a
    );
    assert.deepEqual([row.a11y.baseline, row.a11y.new], [[], 1], 'counted against it again');
  } finally {
    await app.stop();
  }
});

test("a check's write waits for an approval under way: a record it drops stays dropped", async (t) => {
  const f = fixture({ t });
  const { app, srv, S, read } = await start(f);
  try {
    const [a, b] = [f.ids.ok, f.ids.changed];
    await review(srv, S, 'reject', a, { via: 'dashboard' });
    const approving = review(srv, S, 'approve', b, { via: 'dashboard' });
    // The approval has read review.json (with `a` in it) and awaits its capture.
    await new Promise((r) => setImmediate(r));
    const checked = keepDecisions(S, [], [[a, { id: a, pass: false }]]);
    await Promise.all([approving, checked]);
    const rv = read('reports/review.json');
    assert.equal(rv[a], undefined, "the approval's write did not bring the rejection back");
    assert.equal(rv[b].state, 'approved');
  } finally {
    await app.stop();
  }
});

test("a server check keeps a person's accept while a11y.json holds its list", async (t) => {
  const f = fixture({ t });
  const a = f.ids.a11y;
  setA11y(f, a, { violations, new: 1, baseline: [] });
  const { app, srv, S, read } = await start(f);
  try {
    await a11yReview(srv, S, 'a11y-accept', a, { via: 'dashboard' });
    const accepted = read('reports/a11y-review.json')[a];
    const entries = S.manifest.stories.filter((e) => e.id === a);
    const row = { id: a, pass: true, a11y: { violations, new: 0, baseline: ['color-contrast'] } };
    await keepDecisions(S, entries, [[a, row]]);
    assert.deepEqual(read('reports/a11y-review.json')[a], accepted, 'kept');
    await refused(
      a11yReview(srv, S, 'a11y-reject', a, { via: 'mcp' }),
      /^rejecting an accept needs a person: use the dashboard$/
    );
    // A violation off the list: the next check drops it.
    const more = [...violations, { ...violations[0], id: 'region' }];
    await keepDecisions(S, entries, [[a, { ...row, a11y: { violations: more } }]]);
    assert.equal(read('reports/a11y-review.json')[a], undefined);
  } finally {
    await app.stop();
  }
});

test('a check renders only after an approval under way has written its decision', async (t) => {
  const f = fixture({ t });
  // A stand-in Storybook that notes what review.json held when the check asked for its index.
  /** @type {(Record<string, { state?: string }> | null)[]} */
  const asked = [];
  let armed = false;
  const sb = createServer((_req, res) => {
    if (armed) asked.push(JSON.parse(readFileSync(join(f.px, 'reports', 'review.json'), 'utf8')));
    res.writeHead(500).end();
  });
  await new Promise((ok) => sb.listen(0, '127.0.0.1', () => ok(null)));
  t.after(() => sb.close());
  const cfgPath = join(f.repo, 'pxsig.config.json');
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
  const port = /** @type {import('node:net').AddressInfo} */ (sb.address()).port;
  writeFileSync(
    cfgPath,
    JSON.stringify({ ...cfg, storybook: { url: `http://127.0.0.1:${port}` } })
  );
  const { app, srv, S } = await start(f);
  try {
    const [a, b] = [f.ids.ok, f.ids.changed];
    // The approval's capture takes a while.
    const rust = srv.rust;
    /** @type {typeof rust} */
    const slow = async (m, p) => {
      if (m === 'capture') await new Promise((r) => setTimeout(r, 400));
      return rust(m, p);
    };
    srv.rust = slow;
    const approving = review(srv, S, 'approve', b, { via: 'dashboard' });
    await new Promise((r) => setImmediate(r));
    armed = true;
    await enqueue(srv, S, { ids: [a] });
    await approving;
    await S.running;
    armed = false;
    assert.ok(asked.length, 'the check asked for the index');
    assert.equal(asked[0]?.[b]?.state, 'approved', 'the approval was written first');
  } finally {
    await app.stop();
  }
});

test("an approval's undo leaves an accept made since its check", async (t) => {
  const f = fixture({ t });
  const id = f.ids.changed;
  setA11y(f, id, { violations, new: 1, baseline: [] });
  const { app, srv, S, read, post } = await start(f);
  try {
    await review(srv, S, 'approve', id, { via: 'dashboard' });
    assert.deepEqual(read('a11y.json')[id], ['color-contrast']);
    // A check keeps the approval and finds one more violation, which a person accepts.
    const more = [...violations, { ...violations[0], id: 'region' }];
    const entries = S.manifest.stories.filter((e) => e.id === id);
    await keepDecisions(S, entries, [[id, { id, pass: true, a11y: { violations: more } }]]);
    assert.equal(read('reports/review.json')[id].state, 'approved', 'kept');
    setA11y(f, id, { violations: more, new: 1, baseline: ['color-contrast'] });
    await a11yReview(srv, S, 'a11y-accept', id, { via: 'dashboard' });
    assert.deepEqual(read('a11y.json')[id], ['color-contrast', 'region']);
    const undone = await post('unreview', { id });
    assert.equal(undone.status, 200, JSON.stringify(undone.json));
    assert.deepEqual(
      read('a11y.json')[id],
      ['color-contrast', 'region'],
      "the accept's list stays"
    );
    assert.equal(undone.json.notice, LIST_LEFT(id), 'the answer says so');
  } finally {
    await app.stop();
  }
});

test("an accept's undo leaves a list changed since, and says so", async (t) => {
  const f = fixture({ t });
  const id = f.ids.changed;
  setA11y(f, id, { violations, new: 1, baseline: [] });
  const { app, srv, S, read, post } = await start(f);
  try {
    await a11yReview(srv, S, 'a11y-accept', id, { via: 'dashboard' });
    // An approval since writes the list of its render.
    const more = [...violations, { ...violations[0], id: 'region' }];
    setA11y(f, id, { violations: more, new: 1, baseline: ['color-contrast'] });
    await review(srv, S, 'approve', id, { via: 'dashboard' });
    const undone = await post('a11y-unreview', { id });
    assert.equal(undone.status, 200, JSON.stringify(undone.json));
    assert.deepEqual(read('a11y.json')[id], ['color-contrast', 'region'], "the approval's list");
    assert.equal(undone.json.notice, LIST_LEFT(id), 'the answer says so');
    assert.equal(read('reports/a11y-review.json')[id], undefined, 'the accept is undone');
  } finally {
    await app.stop();
  }
});

test("a check without axe results keeps a person's accept; the MCP's a11y-reject stays refused", async (t) => {
  const f = fixture({ t });
  const a = f.ids.a11y;
  setA11y(f, a, { violations, new: 1, baseline: [] });
  const { app, srv, S, read } = await start(f);
  try {
    await a11yReview(srv, S, 'a11y-accept', a, { via: 'dashboard' });
    const accepted = read('reports/a11y-review.json')[a];
    // `pxsig check --only <id> --no-a11y`: the row has no axe results.
    const { P } = S;
    keepOnDisk(
      { reports: P.store.reports, a11y: P.store.a11y, root: P.workspaceRoot },
      S.manifest.stories,
      [[a, { id: a, pass: true }]],
      { manifest: true }
    );
    assert.deepEqual(read('reports/a11y-review.json')[a], accepted, 'kept');
    await refused(
      a11yReview(srv, S, 'a11y-reject', a, { via: 'mcp' }),
      /^rejecting an accept needs a person: use the dashboard$/
    );
    // A render error drops it, as before.
    keepOnDisk(
      { reports: P.store.reports, a11y: P.store.a11y, root: P.workspaceRoot },
      S.manifest.stories,
      [[a, { id: a, pass: false, error: 'timeout' }]],
      { manifest: true }
    );
    assert.ok(!existsSync(join(f.px, 'reports', 'a11y-review.json')), 'nothing left in it');
  } finally {
    await app.stop();
  }
});

test('a review file that does not parse is left as it is after a check, which says so', async (t) => {
  const f = fixture({ t });
  const { app, S } = await start(f);
  try {
    const a = f.ids.ok;
    const reviewPath = join(f.px, 'reports', 'review.json');
    const damaged = '{\n<<<<<<< HEAD\n  "x--one": { "state": "rejected" }\n=======\n}\n';
    writeFileSync(reviewPath, damaged);
    const { P } = S;
    // `pxsig check` (check/report.mjs): with the whole manifest, a file left empty was removed.
    const said = keepOnDisk(
      { reports: P.store.reports, a11y: P.store.a11y, root: P.workspaceRoot },
      S.manifest.stories,
      [[a, { id: a, pass: true }]],
      { manifest: true }
    );
    assert.match(
      String(said),
      /^the decisions were not updated after this check: cannot read .*review\.json: /
    );
    assert.equal(readFileSync(reviewPath, 'utf8'), damaged, "the CLI's check left it");
    // The server's check, in its decisions' chain.
    await keepDecisions(S, S.manifest.stories, [[a, { id: a, pass: true }]]);
    assert.equal(readFileSync(reviewPath, 'utf8'), damaged, "the server's check left it");
    assert.ok(!existsSync(join(f.px, 'reports', 'a11y-review.json')), 'neither file is written');
  } finally {
    await app.stop();
  }
});

test('an undo with no check since its approval queues no check', async (t) => {
  const f = fixture({ t });
  const { app, srv, S, read } = await start(f);
  try {
    const id = f.ids.changed;
    await review(srv, S, 'approve', id, { via: 'dashboard' });
    assert.equal(await review(srv, S, 'unreview', id, { via: 'dashboard' }), null);
    assert.equal(read('reports/review.json')[id], undefined);
    // The row still holds the verdict against the restored baseline: nothing to check again.
    assert.deepEqual([S.running, S.queued.size], [null, 0]);
  } finally {
    await app.stop();
  }
});
