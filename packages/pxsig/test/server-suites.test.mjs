// test-layer: process — the routes, guards and queue run in the server's own code (serve/routes.mjs, serve/checks.mjs, serve/review.mjs), which starts the engine
/**
 * server-suites.test.mjs — a suite's entries in the server, over HTTP on the fixture: the suite is
 * listed and read (no absolute path in any answer), a decision on a suite entry passes the same
 * guards as any other (no token, the MCP's token: refused) and writes the suite's report, not the
 * project's, and a check of the suite is queued from the suite's manifest and announced with its
 * name. A decision without `suite` is the project manifest's, as before suites. For an id in the
 * project's manifest and a mode suite's, a decision acts only on the render its own row is about
 * (by sha256), never while the id waits in any queue; a route that is not a decision ignores
 * `suite`.
 *
 *   node --test packages/pxsig/test/server-suites.test.mjs
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { NEEDS_PERSON } from '../src/lib/guard.mjs';
import { findWorkspace } from '../src/lib/workspace.mjs';
import { createPxsigServer } from '../src/serve/create.mjs';
import { suiteOf } from '../src/serve/suites.mjs';
import { BROKEN, CHECKER, fixture, hasRust } from './fixture.mjs';
import { raw } from './guard-helpers.mjs';
import { noChildLeft } from './leftover.mjs';
import { skipUnless } from './strict.mjs';

/** The suite entry: Beta's default story, dark, at 390 px. */
const W = 'components-beta--default@dark-390';

/**
 * The fixture with widths in its config and the built-in `responsive` suite's manifest, report
 * (W new) and render.
 * @param {import('node:test').TestContext} t
 */
function withSuite(t) {
  const f = fixture({ t });
  const cfgPath = join(f.repo, 'pxsig.config.json');
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
  writeFileSync(cfgPath, JSON.stringify({ ...cfg, capture: { widths: [390, 1280] } }));
  const story = 'components-beta--default';
  writeFileSync(
    join(f.px, 'manifest.responsive.json'),
    JSON.stringify({
      version: 2,
      project: 'fixture',
      suite: 'responsive',
      skipped: [],
      stories: [
        {
          id: W,
          story,
          mode: 'dark',
          state: null,
          sig: `.pxsig/baselines/components/Beta/${W}.psig`,
          importPath: 'src/components/Beta/Beta.stories.tsx',
          globals: 'theme:dark',
          colorScheme: 'dark',
          viewport: [390, 600],
          width: 390,
          group: `${story}@dark`,
          browser: 'chromium',
          a11y: true,
        },
      ],
    })
  );
  writeFileSync(
    join(f.px, 'reports', 'check-responsive.json'),
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      project: 'fixture',
      suite: 'responsive',
      summary: {},
      rows: [{ id: W, story, mode: 'dark', state: null, pass: false, new: true, reasons: [] }],
    })
  );
  writeFileSync(f.latest(W), CHECKER);
  return f;
}

test(
  'a suite is listed, read, reviewed with every guard and re-checked through the queue',
  { skip: skipUnless(hasRust, 'Rust binary not built') },
  async (t) => {
    const f = withSuite(t);
    const app = createPxsigServer({
      ws: findWorkspace({ cwd: f.repo }),
      flags: {},
      port: 0,
      open: false,
    });
    await app.start();
    const { srv } = app;
    /** @type {[string, Record<string, unknown>][]} */
    const events = [];
    const broadcast = srv.broadcast;
    srv.broadcast = (event, data = {}) => (events.push([event, data]), broadcast(event, data));
    try {
      const S = [...srv.states.values()][0];
      await S.integrityDone;
      const port = Number(new URL(/** @type {string} */ (srv.url)).port);
      /** @param {string} path */
      const get = async (path) => {
        const r = await raw(port, { path });
        // No absolute path: neither the workspace's nor its store's.
        assert.ok(!r.text.includes(f.repo), `${path}: no workspace path`);
        return r;
      };
      /**
       * @param {string} action
       * @param {unknown} body
       * @param {Record<string, string>} [headers]
       */
      const post = (action, body, headers = {}) =>
        raw(port, { method: 'POST', path: `/__pxsig/${action}`, headers, body });
      const cli = { 'x-pxsig-token': /** @type {string} */ (srv.tokens.cli) };
      const mcp = { 'x-pxsig-token': /** @type {string} */ (srv.tokens.mcp) };
      /** @param {string} name */
      const read = (name) => JSON.parse(readFileSync(join(f.px, 'reports', name), 'utf8'));

      // --- read ---------------------------------------------------------------------------------
      const list = /** @type {any} */ ((await get('/__pxsig/suites')).json());
      assert.equal(list.project, 'fixture');
      const brief = list.suites.find((/** @type {any} */ s) => s.name === 'responsive');
      assert.deepEqual(
        [brief.configured, brief.widths, brief.manifest, brief.entries],
        [true, [390, 1280], true, 1]
      );
      assert.equal(brief.report.summary && typeof brief.report.summary, 'object');
      const one = /** @type {any} */ ((await get('/__pxsig/suite?suite=responsive')).json());
      assert.deepEqual(
        [one.stories.map((/** @type {any} */ e) => e.id), one.check.rows[0].id],
        [[W], W]
      );
      assert.equal((await get('/__pxsig/suite?suite=nope')).status, 404);
      assert.equal((await get('/__pxsig/suite')).status, 400);
      const data = /** @type {any} */ ((await get('/__pxsig/data')).json());
      assert.equal(data.suites.responsive.check.rows[0].id, W);
      assert.equal(data.suites.responsive.groups, null);

      // --- review: the same guards --------------------------------------------------------------
      const mainBefore = readFileSync(join(f.px, 'reports', 'check.json'), 'utf8');
      const none = await post('approve', { id: W });
      assert.deepEqual([none.status, none.json().error], [403, NEEDS_PERSON]);
      assert.equal((await post('approve', { id: W }, mcp)).status, 403, "the MCP's token");
      assert.equal((await post('approve', { id: W, suite: 'nope' }, cli)).status, 404);
      assert.ok(!existsSync(f.sig(W)), 'nothing written by a refusal');

      // No suite: the project's manifest, which does not have it.
      const main = await post('approve', { id: W }, cli);
      assert.deepEqual(
        [main.status, main.json().error],
        [404, `${W} is not in manifest.json: it is in suite responsive; name it with \`suite\``]
      );
      const ok = await post('approve', { id: W, suite: 'responsive' }, cli);
      assert.equal(ok.status, 200, ok.text);
      assert.equal(/** @type {any} */ (ok.json()).entry.state, 'approved');
      assert.ok(existsSync(join(f.repo, `.pxsig/baselines/components/Beta/${W}.psig`)));
      assert.equal(read('review.json')[W].state, 'approved');
      assert.equal(
        read('check-responsive.json').rows[0].approved.batch,
        /** @type {any} */ (ok.json()).entry.batch
      );
      assert.equal(
        readFileSync(join(f.px, 'reports', 'check.json'), 'utf8'),
        mainBefore,
        "the project's report is not the suite's"
      );
      const line = JSON.parse(
        /** @type {string} */ (
          readFileSync(join(f.px, 'approvals.ndjson'), 'utf8').trim().split('\n').at(-1)
        )
      );
      assert.deepEqual([line.id, line.via], [W, 'cli']);
      const review = events.find(([e, d]) => e === 'review' && d.id === W);
      assert.equal(review?.[1].suite, 'responsive');
      // Its undo: the first baseline goes again.
      assert.equal(
        (await post('unreview', { id: W, suite: 'responsive' }, mcp)).status,
        403,
        "the MCP's token"
      );
      const undo = await post('unreview', { id: W, suite: 'responsive' }, cli);
      assert.equal(undo.status, 200, undo.text);
      assert.ok(!existsSync(join(f.repo, `.pxsig/baselines/components/Beta/${W}.psig`)));
      assert.equal(read('check-responsive.json').rows[0].approved, undefined);

      // --- check: the suite's queue -------------------------------------------------------------
      assert.equal((await post('check', { suite: 'nope', ids: [W] })).status, 404);
      const q = await post('check', { suite: 'responsive', ids: [W, f.ids.flaky] });
      assert.equal(q.status, 202, q.text);
      assert.deepEqual(/** @type {any} */ (q.json()).queued, [W]);
      assert.deepEqual(/** @type {any} */ (q.json()).skipped, [
        { name: f.ids.flaky, why: "not in suite responsive's manifest" },
      ]);
      while (S.running) await S.running;
      const checks = events.filter(([e]) => e === 'check').map(([, d]) => d);
      assert.deepEqual(
        checks.map((d) => [d.state, d.suite, d.ids]),
        [
          ['running', 'responsive', [W]],
          // The fixture's Storybook does not answer: nothing rendered, nothing recorded.
          ['error', 'responsive', [W]],
        ]
      );
      assert.equal(readFileSync(join(f.px, 'reports', 'check.json'), 'utf8'), mainBefore);
      const status = /** @type {any} */ ((await get('/__pxsig/status')).json());
      assert.deepEqual([status.running, status.queued], [false, 0]);
    } finally {
      await app.stop();
      await noChildLeft('the server stopped');
    }
  }
);

test(
  "an id in the project's manifest and a mode suite's: decided only on the render its own row is about",
  { skip: skipUnless(hasRust, 'Rust binary not built') },
  async (t) => {
    const f = fixture({ t });
    const id = f.ids.changed;
    // Only in the suite.
    const only = `${id}@wide`;
    // A mode suite with every mode: the project's default-mode ids again.
    const cfgPath = join(f.repo, 'pxsig.config.json');
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
    writeFileSync(cfgPath, JSON.stringify({ ...cfg, suites: { all: { modes: 'all' } } }));
    const shared = /** @type {any} */ (f.manifest.stories.find((e) => e.id === id));
    writeFileSync(
      join(f.px, 'manifest.all.json'),
      JSON.stringify({ ...f.manifest, suite: 'all', stories: [shared, { ...shared, id: only }] })
    );
    const sha = (/** @type {Buffer} */ b) => createHash('sha256').update(b).digest('hex');
    // The project's check rendered it (CHECKER, the fixture's latest render): its row says so.
    const mainPath = join(f.px, 'reports', 'check.json');
    const main = JSON.parse(readFileSync(mainPath, 'utf8'));
    for (const r of main.rows) if (r.id === id) r.renderSha256 = sha(CHECKER);
    writeFileSync(mainPath, JSON.stringify(main));
    /** @param {Record<string, unknown> | null} row the suite's row for the shared id */
    const suiteRow = (row) =>
      writeFileSync(
        join(f.px, 'reports', 'check-all.json'),
        JSON.stringify({
          generatedAt: new Date(Date.now() + 3_600_000).toISOString(),
          summary: {},
          rows: row
            ? [
                {
                  id,
                  story: id,
                  mode: 'dark',
                  state: null,
                  pass: false,
                  changed: true,
                  reasons: [],
                  ...row,
                },
              ]
            : [],
        })
      );
    // A newer suite check that skipped it, as `pxsig check --suite all --only …` writes.
    suiteRow({ skipped: true, pass: true, changed: false });
    const app = createPxsigServer({
      ws: findWorkspace({ cwd: f.repo }),
      flags: {},
      port: 0,
      open: false,
    });
    await app.start();
    const { srv } = app;
    try {
      const S = [...srv.states.values()][0];
      await S.integrityDone;
      const port = Number(new URL(/** @type {string} */ (srv.url)).port);
      const cli = { 'x-pxsig-token': /** @type {string} */ (srv.tokens.cli) };
      /** @param {string} action @param {unknown} body */
      const post = (action, body) =>
        raw(port, { method: 'POST', path: `/__pxsig/${action}`, headers: cli, body });
      const sig = readFileSync(f.sig(id));

      // The render on disk is the project's: no suite decides in manifest.json, as before suites,
      // whatever the suite's report says.
      assert.equal((await post('reject', { id })).status, 200);
      assert.equal((await post('unreview', { id })).status, 200);

      // The suite's check rendered it again: the project's verdict is not about these bytes.
      writeFileSync(f.latest(id), BROKEN);
      suiteRow({ renderSha256: sha(BROKEN), checkedAt: new Date().toISOString() });
      for (const suite of [undefined, null, '']) {
        const r = await post('approve', { id, suite });
        assert.equal(r.status, 409, r.text);
        assert.equal(
          r.json().error,
          `${id}: the render on disk is not the one its verdict in manifest.json is about (another manifest renders this id too); re-check it there before deciding it`
        );
      }
      // No verdict in the suite's report: refused there too.
      suiteRow(null);
      const none = await post('approve', { id, suite: 'all' });
      assert.equal(none.status, 409, none.text);
      assert.match(none.json().error, /has no verdict in manifest\.all\.json/);
      // Its own row says the render failed.
      suiteRow({ error: 'Storybook error page' });
      const failed = await post('approve', { id, suite: 'all' });
      assert.equal(failed.status, 409);
      assert.match(failed.json().error, /did not render/);
      assert.deepEqual(readFileSync(f.sig(id)), sig, 'nothing written');

      // A suite-only id, with no suite or `suite: null`, is not in manifest.json: 404, reject too.
      for (const suite of [undefined, null])
        assert.equal((await post('reject', { id: only, suite })).status, 404);

      // Waiting in the suite's queue refuses every decision that reads a row, wherever it is sent.
      suiteRow({ renderSha256: sha(BROKEN) });
      const A = /** @type {any} */ (suiteOf(S, 'all'));
      A.queued.add(id);
      for (const [action, body] of /** @type {[string, Record<string, unknown>][]} */ ([
        ['approve', { id, suite: 'all' }],
        ['reject', { id, suite: 'all' }],
        ['a11y-accept', { id, suite: 'all' }],
        ['reject', { id: f.ids.ok }],
      ])) {
        if (body.id === f.ids.ok) A.queued.add(f.ids.ok);
        const r = await post(action, body);
        assert.equal(r.status, 409, `${action} ${JSON.stringify(body)}: ${r.text}`);
        assert.match(r.json().error, /is being re-checked/);
      }
      A.queued.clear();

      // The suite's verdict is about the render on disk: decided there, into its report only.
      const mainBefore = readFileSync(mainPath, 'utf8');
      const ok = await post('approve', { id, suite: 'all' });
      assert.equal(ok.status, 200, ok.text);
      const all = JSON.parse(readFileSync(join(f.px, 'reports', 'check-all.json'), 'utf8'));
      assert.equal(all.rows[0].approved.batch, /** @type {any} */ (ok.json()).entry.batch);
      assert.equal(readFileSync(mainPath, 'utf8'), mainBefore, "only the suite's report");

      // The project's render back on disk: no suite decides in manifest.json again.
      writeFileSync(f.latest(id), CHECKER);
      assert.equal((await post('reject', { id })).status, 200);
      // An id in manifest.json alone: as before, without `suite`, with no render hash in its row.
      assert.equal((await post('reject', { id: f.ids.drift })).status, 200);

      // A route that is not a decision acts on the project, whatever `suite` says.
      const rep = await post('repair', { suite: 'nope' });
      assert.equal(rep.status, 200, rep.text);
    } finally {
      await app.stop();
      await noChildLeft('the server stopped');
    }
  }
);
