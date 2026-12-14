// test-layer: process — the routes, guards and queue run in the server's own code (serve/routes.mjs, serve/checks.mjs, serve/review.mjs), which starts the engine
/**
 * server-suites.test.mjs — a suite's entries in the server, over HTTP on the fixture: the suite is
 * listed and read (no absolute path in any answer), a decision on a suite entry passes the same
 * guards as any other (no token, the MCP's token: refused) and writes the suite's report, not the
 * project's, and a check of the suite is queued from the suite's manifest and announced with its
 * name. An id in the project's manifest and a mode suite's is decided only in the manifest the
 * request names, and a route that is not a decision ignores `suite`.
 *
 *   node --test packages/pxsig/test/server-suites.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { NEEDS_PERSON } from '../src/lib/guard.mjs';
import { findWorkspace } from '../src/lib/workspace.mjs';
import { createPxsigServer } from '../src/serve/create.mjs';
import { suiteOf } from '../src/serve/suites.mjs';
import { CHECKER, fixture, hasRust } from './fixture.mjs';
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

      const ok = await post('approve', { id: W }, cli);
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
      assert.equal((await post('unreview', { id: W }, mcp)).status, 403, "the MCP's token");
      const undo = await post('unreview', { id: W }, cli);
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
  "an id in the project's manifest and a mode suite's: a decision names its manifest; other routes ignore `suite`",
  { skip: skipUnless(hasRust, 'Rust binary not built') },
  async (t) => {
    const f = fixture({ t });
    const id = f.ids.changed;
    // A mode suite with every mode: the project's default-mode ids again.
    const cfgPath = join(f.repo, 'pxsig.config.json');
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
    writeFileSync(cfgPath, JSON.stringify({ ...cfg, suites: { all: { modes: 'all' } } }));
    writeFileSync(
      join(f.px, 'manifest.all.json'),
      JSON.stringify({
        ...f.manifest,
        suite: 'all',
        stories: f.manifest.stories.filter((e) => e.id === id),
      })
    );
    const row = {
      id,
      story: id,
      mode: 'dark',
      state: null,
      pass: false,
      changed: true,
      reasons: [],
    };
    writeFileSync(
      join(f.px, 'reports', 'check-all.json'),
      JSON.stringify({ generatedAt: new Date().toISOString(), summary: {}, rows: [row] })
    );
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
      const mainBefore = readFileSync(join(f.px, 'reports', 'check.json'), 'utf8');
      const sig = readFileSync(f.sig(id));

      const both = await post('approve', { id });
      assert.equal(both.status, 409, both.text);
      assert.match(
        both.json().error,
        /is in more than one manifest \(manifest\.json, manifest\.all\.json\): name the one/
      );
      assert.deepEqual(readFileSync(f.sig(id)), sig, 'nothing written');
      // Waiting in the suite's queue refuses it through the project's manifest too.
      const A = /** @type {any} */ (suiteOf(S, 'all'));
      A.queued.add(id);
      assert.equal((await post('approve', { id, suite: null })).status, 409);
      A.queued.delete(id);

      const ok = await post('approve', { id, suite: 'all' });
      assert.equal(ok.status, 200, ok.text);
      const all = JSON.parse(readFileSync(join(f.px, 'reports', 'check-all.json'), 'utf8'));
      assert.equal(all.rows[0].approved.batch, /** @type {any} */ (ok.json()).entry.batch);
      assert.equal(
        readFileSync(join(f.px, 'reports', 'check.json'), 'utf8'),
        mainBefore,
        "only the suite's report"
      );

      // A route that is not a decision acts on the project, whatever `suite` says.
      const rep = await post('repair', { suite: 'nope' });
      assert.equal(rep.status, 200, rep.text);
    } finally {
      await app.stop();
      await noChildLeft('the server stopped');
    }
  }
);
