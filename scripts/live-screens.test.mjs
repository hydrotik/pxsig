// The live screens (scripts/live/): their ids, the response scrub's strictness, the guards, and the
// coverage ratchet: every server route the dashboard calls is covered by a flow or listed, with a
// reason, in UNCOVERED, a list that may only shrink.
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FEATURES, STEPS, UNCOVERED } from './live/flows.mjs';
import { liveCatalogue } from './live/run.mjs';
import { assertSafeUrl } from './live/server.mjs';
import { FIXED_COMMIT, FIXED_MS, routeOf, scrubber } from './live/volatile.mjs';
import { gateFacts } from '../packages/dashboard/fixtures/gate-report.mjs';
/** @import { GateFacts } from '../packages/pxsig/src/lib/gate-report.mjs' */
import { gateText, issueUrl } from '../packages/pxsig/src/lib/gate-report/text.mjs';
import { wantsLive } from './screens-container.mjs';
import { screenEntries } from './screens-check.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
/** L1's list (2026-11-03): UNCOVERED may only lose entries. */
const UNCOVERED_AT_L1 = [
  'approve-story',
  'a11y-accept',
  'a11y-reject',
  'a11y-unreview',
  'a11y-unaccept',
  'repair',
];

test('44 live screens: every step in both themes, ids live--<flow>-<n>@<theme>', () => {
  const e = screenEntries(
    liveCatalogue(),
    (id, section) => `.pxsig/baselines/${section}/${id}.psig`,
    () => 'scripts/live/flows.mjs'
  );
  assert.equal(e.length, 44);
  assert.ok(e.every((x) => /^live--[a-z-]+-\d+@(dark|light)$/.test(x.id)));
  assert.ok(e.every((x) => x.sig.startsWith('.pxsig/baselines/live/')));
  assert.deepEqual(
    e.filter((x) => x.mode === 'dark').map((x) => x.id.replace('@dark', '')),
    [
      'live--open-1',
      'live--approve-1',
      'live--approve-2',
      'live--approve-3',
      'live--reject-1',
      'live--undo-1',
      'live--recheck-1',
      'live--check-all-1',
      'live--changed-1',
      'live--changed-2',
      'live--react-1',
      'live--react-2',
      'live--react-3',
      'live--dismiss-1',
      'live--dismiss-2',
      'live--read-only-1',
      'live--report-1',
      'live--record-repair-1',
      'live--record-repair-2',
      'live--mark-reviewed-1',
      'live--mark-reviewed-2',
      'live--offline-1',
    ]
  );
});

test('each feature numbers its steps 1, 2, … with no gap, and every step has a feature', () => {
  for (const f of FEATURES) {
    const ns = STEPS.filter((s) => s.feature === f.id).map((s) => s.n);
    assert.deepEqual(
      [...ns].sort((a, b) => a - b),
      ns.map((_, i) => i + 1),
      f.id
    );
  }
  assert.ok(STEPS.every((s) => FEATURES.some((f) => f.id === s.feature)));
});

test('the scrub rewrites what varies, and keeps the order of a displayed time', () => {
  const sc = scrubber();
  const data = (/** @type {string} */ at) => ({
    generatedAt: at,
    check: {
      generatedAt: at,
      rows: [{ checkedAt: at, renderMs: 812 }],
      summary: { renderWallMs: 1, rustEngineMs: 2, totalMs: 3 },
    },
    history: [{ at, summary: { elapsedMs: 4 } }],
    storybook: { baseUrl: 'http://127.0.0.1:52601' },
    react: { report: { base: { since: 'main', commit: 'd3bdd51' } } },
    build: {
      pxsig: '0.7.7',
      commit: '3ae2540ba239b5a8fc272fbf7b3a5b7f5a238664',
      dirty: false,
      designSystem: { commit: '4142f335fa19cd218c85c932a48bb70d6cde4345', dirty: false },
      adapter: 'hydrotik',
      builtAt: at,
    },
    integrity: null,
  });
  const a = data('2026-11-04T02:40:38.573Z');
  const b = data('2026-11-04T02:41:00.000Z');
  assert.deepEqual(sc.scrub('data', a), []);
  assert.deepEqual(sc.scrub('data', b), []);
  assert.equal(a.check.generatedAt, '2026-10-25T11:01:00.000Z');
  assert.equal(b.check.generatedAt, '2026-10-25T11:02:00.000Z');
  assert.equal(a.check.rows[0].checkedAt, '2026-10-25T12:00:00.000Z');
  assert.equal(a.check.rows[0].renderMs, FIXED_MS);
  assert.equal(a.storybook.baseUrl, 'http://127.0.0.1:1');
  // The staged base's commit hashes the example's files: a dependency bump must not show.
  assert.equal(a.react.report.base.commit, FIXED_COMMIT);
  // The served build's identity: every build of the checkout reads the same.
  assert.deepEqual(
    [a.build.commit, a.build.designSystem.commit, a.build.builtAt],
    [FIXED_COMMIT, FIXED_COMMIT, '2026-10-25T12:00:00.000Z']
  );
  const release = { ...data('2026-11-04T02:40:38.573Z'), build: { pxsig: '0.7.7', commit: null } };
  assert.deepEqual(sc.scrub('data', release), [], 'a release build: nothing to rewrite');
});

test('the scrub is strict: a missing field and a leftover time, port, duration or commit fail', () => {
  const sc = scrubber();
  const problems = sc.scrub('data', {
    generatedAt: '2026-11-04T02:40:38.573Z',
    check: { summary: { renderWallMs: 1, rustEngineMs: 2, totalMs: 3 }, rows: [] },
    history: [],
    storybook: { baseUrl: 'http://127.0.0.1:52601' },
    review: { x: { at: '2026-11-04T02:40:38.573Z' } },
    other: { when: '2026-11-04T02:40:38.573Z', link: 'see http://127.0.0.1:52600/x', waitMs: 9 },
    react: { report: { base: { since: 'main', commit: 'main' } }, plan: { sha: '6951869' } },
  });
  assert.deepEqual(problems, [
    'data: check.generatedAt is missing',
    'data: react.report.base.commit is not a commit',
    'data: other.when holds a time no rule rewrites',
    'data: other.link holds a server address with its port',
    'data: other.waitMs is a duration no rule rewrites',
    'data: react.plan.sha is a commit no rule rewrites',
  ]);
  assert.deepEqual(sc.scrub('status', { dashboard: 42 }), ['status: dashboard is not a URL']);
});

test("a row's long tasks are left out, and a runtime they were all of", () => {
  const row = (/** @type {unknown} */ runtime) => ({ id: 'a--b@light', renderMs: 5, runtime });
  const body = {
    generatedAt: '2026-11-04T02:40:38.573Z',
    check: {
      generatedAt: '2026-11-04T02:40:38.573Z',
      summary: { renderWallMs: 1, rustEngineMs: 2, totalMs: 3 },
      rows: [
        row({ errors: [], warnings: [], longTasks: { count: 1, longestMs: 87 } }),
        row({
          errors: [],
          warnings: [{ source: 'console', message: 'w' }],
          longTasks: { count: 2, longestMs: 140 },
        }),
        row({ errors: [], warnings: [], unread: true, longTasks: { count: 1, longestMs: 60 } }),
        { id: 'c--d@light', renderMs: 5 },
      ],
    },
    history: [],
    storybook: { baseUrl: 'http://127.0.0.1:52601' },
  };
  assert.deepEqual(scrubber().scrub('data', body), []);
  const [only, warned, unread, none] = /** @type {Record<string, unknown>[]} */ (body.check.rows);
  assert.equal('runtime' in only, false, 'long tasks alone: no Runtime section');
  assert.deepEqual(warned.runtime, { errors: [], warnings: [{ source: 'console', message: 'w' }] });
  assert.deepEqual(unread.runtime, { errors: [], warnings: [], unread: true });
  assert.equal('runtime' in none, false);
  // What the runtime keeps is still checked: a time in a kept message fails the step.
  const rows = (/** @type {unknown[]} */ r) => ({ ...body, check: { ...body.check, rows: r } });
  const kept = rows([
    row({ errors: [{ source: 'console', message: 'at 2026-11-04T02:40:38.573Z' }], warnings: [] }),
  ]);
  assert.deepEqual(scrubber().scrub('data', kept), [
    'data: check.rows[0].runtime.errors[0].message holds a time no rule rewrites',
  ]);
  assert.deepEqual(scrubber().scrub('data', rows([row([1])])), [
    'data: check.rows[0].runtime is not an object',
  ]);
});

test('only the answers with something volatile are routed through the scrub', () => {
  assert.equal(routeOf('http://127.0.0.1:5/__pxsig/data?project=x'), 'data');
  assert.equal(routeOf('http://127.0.0.1:5/__pxsig/status'), 'status');
  assert.equal(routeOf('http://127.0.0.1:5/__pxsig/events'), null);
  assert.equal(routeOf('http://127.0.0.1:5/__pxsig/gate-report?id=a--b'), 'gate-report');
  assert.equal(routeOf('http://127.0.0.1:5/__pxsig/gate-report/self-check'), null);
  assert.equal(routeOf('http://127.0.0.1:5/p/x/renders/latest/a.png'), null);
});

test("a live gate report shows fixed versions and machines, not the host's or the release's", () => {
  const facts = (/** @type {string} */ arch, /** @type {string} */ v) => {
    const f = /** @type {GateFacts} */ (gateFacts());
    f.pxsig = v;
    f.engine = v;
    f.environment.render =
      f.environment.baseline = `Linux ${arch} · chromium 145 · GPU swiftshader`;
    return f;
  };
  const answer = (/** @type {string} */ arch, /** @type {string} */ v) => {
    const f = facts(arch, v);
    return { text: gateText(f), url: issueUrl(f).url, trimmed: [], facts: f, image: null };
  };
  const a = answer('x64', '0.7.7');
  const b = answer('arm64', '0.7.8');
  assert.notEqual(a.text, b.text);
  assert.deepEqual(scrubber().scrub('gate-report', a), []);
  assert.deepEqual(scrubber().scrub('gate-report', b), []);
  assert.equal(a.text, b.text);
  assert.equal(a.url, b.url);
  assert.ok(!/0\.7\.|arm64/.test(a.text + a.url));
  assert.match(a.text, /pxsig 0\.0\.0-live · engine 0\.0\.0-live/);
  assert.match(a.text, /environments same/);
  assert.deepEqual(scrubber().scrub('gate-report', { text: 'x', url: 'y' }), [
    'gate-report: facts is missing',
  ]);
});

test("a person's own servers are never talked to", () => {
  assert.throws(() => assertSafeUrl('http://127.0.0.1:6070'), /refusing/);
  assert.throws(() => assertSafeUrl('http://127.0.0.1:6006/x'), /refusing/);
  assert.throws(() => assertSafeUrl('http://example.com:5000'), /refusing/);
  assert.equal(assertSafeUrl('http://127.0.0.1:52600'), 'http://127.0.0.1:52600');
});

test('the container stages the live workspace only when live screens run', () => {
  assert.equal(wantsLive([]), true);
  assert.equal(wantsLive(['--no-live']), false);
  assert.equal(wantsLive(['--only', 'inspector.header']), false);
  assert.equal(wantsLive(['--only', 'inspector.header,live.open']), true);
});

/** Every `/__pxsig/<route>` the dashboard's source names, `${action}` expanded from its union. */
function dashboardRoutes() {
  /** @type {Set<string>} */
  const routes = new Set();
  const walk = (/** @type {string} */ dir) => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(n) && !/\.test\./.test(n)) {
        const text = readFileSync(p, 'utf8');
        for (const m of text.matchAll(/\/__pxsig\/([a-z0-9-]*)(\$\{action\})?/g)) {
          if (!m[2]) {
            if (m[1]) routes.add(m[1]);
            continue;
          }
          // The `action` parameter's union, declared before the template that uses it.
          const decl = [
            ...text.slice(0, m.index).matchAll(/action:\s*((?:'[a-z-]+'\s*\|?\s*)+)/g),
          ].at(-1);
          assert.ok(decl, `${n}: /__pxsig/${m[1]}\${action} with no union to expand`);
          for (const a of decl[1].matchAll(/'([a-z-]+)'/g)) routes.add(`${m[1]}${a[1]}`);
        }
      }
    }
  };
  walk(join(repo, 'packages', 'dashboard', 'src'));
  return routes;
}

test('coverage ratchet: every route the dashboard calls is covered by a flow or listed', () => {
  const routes = dashboardRoutes();
  const covered = new Set(FEATURES.flatMap((f) => f.covers));
  for (const r of ['data', 'status', 'session', 'approve', 'check']) assert.ok(routes.has(r), r);
  const missing = [...routes].filter((r) => !covered.has(r) && !(r in UNCOVERED));
  assert.deepEqual(missing, [], 'a dashboard route no live flow covers: add a step, or list it');
  for (const r of Object.keys(UNCOVERED)) {
    assert.ok(!covered.has(r), `${r} is covered now: take it off UNCOVERED`);
    assert.ok(routes.has(r), `${r} is no longer called by the dashboard: take it off UNCOVERED`);
    assert.ok(UNCOVERED_AT_L1.includes(r), `${r}: UNCOVERED may only shrink`);
    assert.ok(UNCOVERED[r].length > 10, `${r}: say why it is not covered`);
  }
});
