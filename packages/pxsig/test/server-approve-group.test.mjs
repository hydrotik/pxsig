// test-layer: process — the route's guards (the dashboard link, the CLI's and the MCP's tokens) and every approval go through the server's own code over HTTP, which starts the engine
/**
 * server-approve-group.test.mjs — approving and rejecting a width group (serve/approve-batch.mjs)
 * over HTTP on the fixture: refused without a person (no token, the MCP's token, a browser without
 * the dashboard link) and outside a width suite; with `responsive.reviewEveryWidth` on, refused
 * until every changed width is listed as viewed for the check that was shown; each width logged on
 * its own line with `group` and `viewed`, in one batch that `approve undo` takes back as a whole; a
 * member whose masks changed, or whose render on disk is not its row's, left out with why.
 *
 *   node --test packages/pxsig/test/server-approve-group.test.mjs
 *
 * Needs the Rust binary (the engine writes the baselines); skipped without it.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { undo, undoEntries } from '../src/lib/approvals.mjs';
import { linkCookie, NEEDS_LINK, NEEDS_PERSON } from '../src/lib/guard.mjs';
import { findWorkspace } from '../src/lib/workspace.mjs';
import { createPxsigServer } from '../src/serve/create.mjs';
import { suiteOf } from '../src/serve/suites.mjs';
import { BROKEN, CHECKER, fixture, hasRust } from './fixture.mjs';
import { raw } from './guard-helpers.mjs';
import { noChildLeft } from './leftover.mjs';
import { skipUnless } from './strict.mjs';

const STORY = 'components-beta--default';
const GROUP = `${STORY}@dark`;
const W390 = `${GROUP}-390`;
const W1280 = `${GROUP}-1280`;
const GENERATED = '2026-12-14T10:00:00.000Z';
const sha = (/** @type {Buffer} */ b) => createHash('sha256').update(b).digest('hex');

/**
 * A width suite entry of the fixture's Beta story.
 * @param {number} width
 * @param {string} [group]
 */
const entry = (width, group = GROUP) => ({
  id: `${GROUP}-${width}`,
  story: STORY,
  mode: 'dark',
  state: null,
  sig: `.pxsig/baselines/components/Beta/${GROUP}-${width}.psig`,
  importPath: 'src/components/Beta/Beta.stories.tsx',
  globals: 'theme:dark',
  colorScheme: 'dark',
  viewport: [width, 600],
  width,
  group,
  browser: 'chromium',
  a11y: true,
});

/**
 * The fixture with `capture.widths` (390 and 1280 unless `capture` says otherwise), the built-in
 * `responsive` suite's manifest (one group at `widths`, the story's own when they differ), its
 * report (each new, each row about the render on disk) and the renders.
 * @param {import('node:test').TestContext} t
 * @param {{ responsive?: object, rows?: Record<string, object>, extra?: object[], widths?: number[], capture?: object | null }} [o]
 */
function withGroup(
  t,
  {
    responsive,
    rows = {},
    extra = [],
    widths = [390, 1280],
    capture = { widths: [390, 1280] },
  } = {}
) {
  const ids = widths.map((w) => `${GROUP}-${w}`);
  const f = fixture({ t });
  const cfgPath = join(f.repo, 'pxsig.config.json');
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
  writeFileSync(
    cfgPath,
    JSON.stringify({
      ...cfg,
      ...(capture ? { capture } : { suites: { responsive: { widths: true } } }),
      ...(responsive ? { responsive } : {}),
    })
  );
  writeFileSync(
    join(f.px, 'manifest.responsive.json'),
    JSON.stringify({
      version: 2,
      project: 'fixture',
      suite: 'responsive',
      skipped: [],
      stories: [...widths.map((w) => entry(w)), ...extra],
    })
  );
  writeFileSync(
    join(f.px, 'reports', 'check-responsive.json'),
    JSON.stringify({
      generatedAt: GENERATED,
      project: 'fixture',
      suite: 'responsive',
      summary: {},
      rows: ids.map((id) => ({
        id,
        story: STORY,
        mode: 'dark',
        state: null,
        pass: false,
        new: true,
        reasons: [],
        renderSha256: sha(CHECKER),
        ...rows[id],
      })),
    })
  );
  for (const id of ids) writeFileSync(f.latest(id), CHECKER);
  return f;
}

/**
 * A started server on `f`, and how to post to it.
 * @param {ReturnType<typeof fixture>} f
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
  const port = Number(new URL(/** @type {string} */ (srv.url)).port);
  /**
   * @param {string} action
   * @param {unknown} body
   * @param {Record<string, string>} [headers]
   */
  const post = (action, body, headers = {}) =>
    raw(port, { method: 'POST', path: `/__pxsig/${action}`, headers, body });
  const cookie = `${linkCookie(port)}=${srv.links.redeem(srv.links.mint())}`;
  const own = `http://127.0.0.1:${port}`;
  return {
    app,
    S,
    post,
    cli: { 'x-pxsig-token': /** @type {string} */ (srv.tokens.cli) },
    mcp: { 'x-pxsig-token': /** @type {string} */ (srv.tokens.mcp) },
    dashboard: { origin: own, 'sec-fetch-site': 'same-origin', cookie },
    browser: { origin: own, 'sec-fetch-site': 'same-origin' },
    stop: async () => {
      await app.stop();
      await noChildLeft('the server stopped');
    },
  };
}

/** @param {string} px */
const lines = (px) =>
  existsSync(join(px, 'approvals.ndjson'))
    ? readFileSync(join(px, 'approvals.ndjson'), 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l))
    : [];

test(
  'a width group: a person only, in a width suite, every width on its own line in one batch, undone as one',
  { skip: skipUnless(hasRust, 'Rust binary not built') },
  async (t) => {
    const f = withGroup(t);
    const s = await start(f);
    try {
      const body = { suite: 'responsive', group: GROUP, viewed: [390] };
      // No person: refused, nothing written.
      for (const [headers, error] of /** @type {[Record<string, string>, string][]} */ ([
        [{}, NEEDS_PERSON],
        [s.mcp, NEEDS_PERSON],
        [s.browser, NEEDS_LINK],
      ])) {
        for (const action of ['approve-group', 'reject-group']) {
          const r = await s.post(action, body, headers);
          assert.deepEqual([r.status, r.json().error], [403, error], `${action} ${r.text}`);
        }
      }
      // Only a width suite has groups; a group is `<story>[__<state>]@<mode>`.
      const noSuite = await s.post('approve-group', { group: GROUP }, s.cli);
      assert.deepEqual(
        [noSuite.status, noSuite.json().error],
        [400, 'width groups are in a width suite: name it with `suite`']
      );
      for (const group of [STORY, '../x', 7])
        assert.equal((await s.post('approve-group', { ...body, group }, s.cli)).status, 400);
      const unknown = await s.post('approve-group', { ...body, group: `${STORY}@light` }, s.cli);
      assert.equal(unknown.status, 404, unknown.text);
      for (const viewed of [[768], '390', [390.5]])
        assert.equal((await s.post('approve-group', { ...body, viewed }, s.cli)).status, 400);
      const stale = await s.post('approve-group', { ...body, generatedAt: 'then' }, s.cli);
      assert.equal(stale.status, 409, stale.text);
      assert.ok(!existsSync(f.sig(W390)) && !existsSync(f.sig(W1280)), 'nothing written');
      assert.deepEqual(lines(f.px), [], 'nothing logged');

      // The dashboard approves the group: both widths, one batch, a line each.
      const ok = await s.post('approve-group', { ...body, generatedAt: GENERATED }, s.dashboard);
      assert.equal(ok.status, 200, ok.text);
      const out = /** @type {any} */ (ok.json());
      assert.deepEqual(
        [out.suite, out.group, out.approved, out.skipped],
        ['responsive', GROUP, [W390, W1280], []]
      );
      const logged = lines(f.px);
      assert.deepEqual(
        logged.map((l) => [l.id, l.via, l.batch, l.group, l.viewed]),
        [
          [W390, 'dashboard', out.batch, GROUP, true],
          [W1280, 'dashboard', out.batch, GROUP, false],
        ]
      );
      assert.ok(existsSync(f.sig(W390)) && existsSync(f.sig(W1280)));
      const rv = JSON.parse(readFileSync(join(f.px, 'reports', 'review.json'), 'utf8'));
      assert.deepEqual([rv[W390].state, rv[W1280].state], ['approved', 'approved']);
      // Again: both already approved, nothing more logged.
      const again = /** @type {any} */ ((await s.post('approve-group', body, s.cli)).json());
      assert.deepEqual(
        again.skipped.map((/** @type {any} */ x) => [x.width, x.why]),
        [
          [390, 'already approved'],
          [1280, 'already approved'],
        ]
      );
      assert.equal(lines(f.px).length, 2);

      // `approve undo <batch>` reads the suites' manifests too: the whole group comes back.
      const P = s.S.P;
      const main = JSON.parse(readFileSync(join(f.px, 'manifest.json'), 'utf8'));
      const every = undoEntries(P, main);
      assert.equal(every.suites.get(W390), 'responsive');
      const res = undo(P, every, out.batch, { git: false });
      assert.deepEqual([res.removed.sort(), res.refused], [[W1280, W390].sort(), []]);
      assert.ok(!existsSync(f.sig(W390)) && !existsSync(f.sig(W1280)));
      // The project's manifest alone cannot undo it: that is why undo reads the suites'.
      assert.equal(undo(P, main, out.batch, { git: false }).refused.length, 2);
    } finally {
      await s.stop();
    }
  }
);

test(
  'reviewEveryWidth: refused until every changed width is viewed in the check that was shown',
  { skip: skipUnless(hasRust, 'Rust binary not built') },
  async (t) => {
    const f = withGroup(t, { responsive: { reviewEveryWidth: true } });
    const s = await start(f);
    try {
      const body = { suite: 'responsive', group: GROUP };
      const noCheck = await s.post('approve-group', { ...body, viewed: [390, 1280] }, s.dashboard);
      assert.equal(noCheck.status, 400, noCheck.text);
      assert.match(noCheck.json().error, /generatedAt/);
      const one = await s.post(
        'approve-group',
        { ...body, viewed: [390], generatedAt: GENERATED },
        s.dashboard
      );
      assert.deepEqual(
        [one.status, one.json().error],
        [409, `${GROUP}: view every changed width before approving the group (not viewed: 1280)`]
      );
      // Viewed on an earlier check: that page is stale.
      const old = await s.post(
        'approve-group',
        { ...body, viewed: [390, 1280], generatedAt: '2026-12-13T10:00:00.000Z' },
        s.dashboard
      );
      assert.equal(old.status, 409, old.text);
      assert.deepEqual(lines(f.px), [], 'nothing logged');
      const ok = await s.post(
        'approve-group',
        { ...body, viewed: [1280, 390], generatedAt: GENERATED },
        s.dashboard
      );
      assert.equal(ok.status, 200, ok.text);
      assert.deepEqual(
        lines(f.px).map((l) => [l.id, l.viewed]),
        [
          [W390, true],
          [W1280, true],
        ]
      );
    } finally {
      await s.stop();
    }
  }
);

test(
  'a member whose masks changed, whose render is not its row or that waits for a check is left out; reject takes one note',
  { skip: skipUnless(hasRust, 'Rust binary not built') },
  async (t) => {
    const f = withGroup(t, {
      rows: { [W1280]: { masksChanged: { added: ['.clock'], removed: [], count: 1 } } },
    });
    const s = await start(f);
    try {
      const body = { suite: 'responsive', group: GROUP };
      const r = /** @type {any} */ ((await s.post('approve-group', body, s.cli)).json());
      assert.deepEqual(r.approved, [W390]);
      assert.deepEqual(r.skipped, [
        { id: W1280, width: 1280, why: 'masks changed: approve it on its own' },
      ]);
      assert.ok(!existsSync(f.sig(W1280)));
      assert.deepEqual(
        lines(f.px).map((l) => [l.id, l.group, l.viewed]),
        [[W390, GROUP, false]]
      );
      // Undone in the dashboard, then the render on disk is another check's.
      assert.equal(
        (await s.post('unreview', { id: W390, suite: 'responsive' }, s.cli)).status,
        200
      );
      writeFileSync(f.latest(W390), BROKEN);
      const stale = /** @type {any} */ ((await s.post('approve-group', body, s.cli)).json());
      assert.deepEqual(stale.approved, []);
      assert.match(stale.skipped[0].why, /render on disk is not the one its last check is about/);

      // No render on disk at all: said so.
      rmSync(f.latest(W390));
      const gone = /** @type {any} */ ((await s.post('approve-group', body, s.cli)).json());
      assert.equal(gone.skipped[0].why, 'no latest render: run a check');
      // Waiting in the suite's queue: refused as an approve of it alone is.
      const A = /** @type {any} */ (suiteOf(s.S, 'responsive'));
      writeFileSync(f.latest(W390), CHECKER);
      A.queued.add(W390);
      const queued = /** @type {any} */ ((await s.post('approve-group', body, s.cli)).json());
      assert.deepEqual(queued.approved, []);
      assert.match(queued.skipped[0].why, /is being re-checked/);
      A.queued.clear();
      assert.deepEqual(lines(f.px).length, 2, 'the approval and its undo only');

      // Reject: one note, every changed width, each its own rejection.
      const rej = await s.post('reject-group', { ...body, note: 'clipped at 390' }, s.dashboard);
      assert.equal(rej.status, 200, rej.text);
      assert.deepEqual(/** @type {any} */ (rej.json()).rejected, [W390, W1280]);
      const rv = JSON.parse(readFileSync(join(f.px, 'reports', 'review.json'), 'utf8'));
      assert.deepEqual([rv[W390].state, rv[W1280].state], ['rejected', 'rejected']);
    } finally {
      await s.stop();
    }
  }
);

test(
  "a story's own widths are its group, in configured order then ascending; keys that disagree with the id stop it",
  { skip: skipUnless(hasRust, 'Rust binary not built') },
  async (t) => {
    for (const [
      label,
      o,
      approved,
    ] of /** @type {[string, Parameters<typeof withGroup>[1], number[]][]} */ ([
      ['story widths [768, 1440]', { widths: [1440, 768] }, [768, 1440]],
      ['story widths [390, 768]', { widths: [768, 390] }, [390, 768]],
      ['a suite of story widths only', { widths: [390], capture: null }, [390]],
    ])) {
      const f = withGroup(t, o);
      const s = await start(f);
      try {
        const r = await s.post('approve-group', { suite: 'responsive', group: GROUP }, s.cli);
        assert.equal(r.status, 200, `${label}: ${r.text}`);
        const out = /** @type {any} */ (r.json());
        assert.deepEqual(
          out.approved,
          approved.map((w) => `${GROUP}-${w}`),
          label
        );
        assert.deepEqual(
          lines(f.px).map((l) => [l.id, l.group, l.batch]),
          approved.map((w) => [`${GROUP}-${w}`, GROUP, out.batch]),
          label
        );
      } finally {
        await s.stop();
      }
    }
    // An entry whose keys do not make its id: nothing is decided.
    const f = withGroup(t, { extra: [{ ...entry(768), width: 1440 }] });
    const s = await start(f);
    try {
      const r = await s.post('approve-group', { suite: 'responsive', group: GROUP }, s.cli);
      assert.equal(r.status, 409, r.text);
      assert.match(
        r.json().error,
        /^components-beta--default@dark-768: its manifest entry does not name group/
      );
      assert.deepEqual(lines(f.px), []);
    } finally {
      await s.stop();
    }
  }
);
