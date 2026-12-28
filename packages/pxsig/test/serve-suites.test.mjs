/**
 * serve-suites.test.mjs — a project's suites in the server (src/serve/suites.mjs), on stand-in
 * project states: which suites a project has, the state a decision means (the suite a non-empty
 * `suite` names, else the project's manifest), what a suite's state keeps of its own and what it
 * shares with its project (the store lock, the running check), the queue across them, and that a
 * decision on an id two manifests share acts only on the render its own row is about. Also the
 * suites' entries whose decisions a check of the project's manifest keeps (lib/workspace
 * `suiteManifestEntries`).
 *
 *   node --test packages/pxsig/test/serve-suites.test.mjs
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  baseOf,
  entryIn,
  manifestOf,
  forRequest,
  knownIds,
  manifestsWith,
  nextQueued,
  queuedAnywhere,
  queuedCount,
  refuseOtherRender,
  suiteNames,
  suiteOf,
  suiteTag,
  suiteTargets,
  suitesData,
} from '../src/serve/suites.mjs';
import { findWorkspace, loadProject, suiteManifestEntries } from '../src/lib/workspace.mjs';
import { tempDir } from './fixture.mjs';

/** @import { ProjectState } from '../src/serve/projects.mjs' */

/** @param {string} id */
const entry = (id) => ({ id, story: id.split(/__|@/)[0], sig: `b/${id}.psig` });

/**
 * A stand-in project state: `main` in its manifest, a configured suite `matrix` (built) and
 * `later` (not built), and a `manifest.responsive.json` in the store that no config names. A
 * check is "running", so no run manifest is written (suiteOf loads one only between checks).
 * @param {import('node:test').TestContext} t
 * @param {string} [name]
 */
function project(t, name = 'web') {
  const root = tempDir('store', t);
  const reports = join(root, 'reports');
  mkdirSync(reports, { recursive: true });
  const manifest = (/** @type {string} */ suite, /** @type {string[]} */ ids) =>
    writeFileSync(
      join(root, `manifest.${suite}.json`),
      JSON.stringify({ version: 2, stories: ids.map(entry) })
    );
  manifest('matrix', ['button--primary@mobile']);
  manifest('responsive', ['button--primary@dark-390', 'button--primary@dark-1280']);
  writeFileSync(
    join(reports, 'check-responsive.json'),
    JSON.stringify({
      generatedAt: 't',
      summary: { failed: 1 },
      groups: { 'button--primary@dark': { widths: [390, 1280] } },
      rows: [],
    })
  );
  const S = /** @type {ProjectState} */ (
    /** @type {unknown} */ ({
      name,
      P: {
        config: { suites: { matrix: { modes: ['mobile'] }, later: {} } },
        // Its entries' sig paths are checked against the workspace (lib/manifest-read.mjs).
        workspaceRoot: root,
        store: {
          root,
          reports,
          /** @param {string | null} [s] */
          check: (s = null) => join(reports, s ? `check-${s}.json` : 'check.json'),
        },
        /** @param {string | null} [s] */
        manifestPath: (s = null) => join(root, s ? `manifest.${s}.json` : 'manifest.json'),
      },
      manifest: { stories: [entry('button--primary')] },
      checkPath: join(reports, 'check.json'),
      queued: new Set(),
      batches: new Map(),
      running: Promise.resolve(),
      lock: { held: true },
    })
  );
  return S;
}

test("a project's suites: configured first, then any manifest in the store", (t) => {
  const S = project(t);
  assert.deepEqual(suiteNames(S), ['matrix', 'later', 'responsive']);
  const data = suitesData(S);
  assert.deepEqual(Object.keys(data), ['matrix', 'later', 'responsive']);
  assert.deepEqual(
    [data.matrix.configured, data.matrix.manifest, data.matrix.entries, data.matrix.report],
    [true, true, 1, null]
  );
  assert.deepEqual([data.later.manifest, data.later.entries], [false, 0]);
  assert.deepEqual(
    [data.responsive.configured, data.responsive.entries, data.responsive.report],
    [false, 2, { generatedAt: 't', summary: { failed: 1 } }]
  );
  assert.deepEqual(data.responsive.groups, { 'button--primary@dark': { widths: [390, 1280] } });
});

test("a decision means the suite it names, else the project's manifest, as before suites", (t) => {
  const S = project(t);
  assert.equal(forRequest(S, {}), S);
  assert.equal(forRequest(S, { id: 'button--primary' }), S, "the project's own id");
  assert.equal(forRequest(S, { id: 'no--such' }), S, 'an unknown id: the project (its 404)');
  for (const suite of [undefined, null, ''])
    assert.equal(forRequest(S, { id: 'button--primary', suite }), S, `suite ${suite}`);
  // An id only a suite has: 404 without that suite named, whatever else the body says.
  for (const suite of [undefined, null, ''])
    assert.throws(
      () => forRequest(S, { id: 'button--primary@dark-390', suite }),
      (/** @type {Error & { status?: number }} */ e) =>
        e.status === 404 &&
        e.message ===
          'button--primary@dark-390 is not in manifest.json: it is in suite responsive; name it with `suite`'
    );
  assert.equal(
    forRequest(S, { id: 'button--primary@dark-390', suite: 'responsive' }).suite,
    'responsive'
  );
  assert.equal(forRequest(S, { suite: 'matrix' }).suite, 'matrix');
  assert.equal(forRequest(S, { suite: 'matrix' }), forRequest(S, { suite: 'matrix' }), 'kept');
  assert.throws(
    () => forRequest(S, { suite: 'nope' }),
    (/** @type {Error & { status?: number }} */ e) =>
      e.status === 404 &&
      e.message === 'project "web" has no suite "nope" (suites: matrix, later, responsive)'
  );
  assert.throws(
    () => forRequest(S, { suite: 3 }),
    (/** @type {Error & { status?: number }} */ e) => e.status === 400
  );
  // A name is a path only once it is a suite: one outside the store is not.
  assert.equal(suiteOf(S, '../../etc'), null);
  assert.equal(entryIn(S, 'button--primary@mobile')?.id, 'button--primary@mobile');
  assert.deepEqual(
    [...knownIds(S)].sort(),
    [
      'button--primary',
      'button--primary@dark-1280',
      'button--primary@dark-390',
      'button--primary@mobile',
    ],
    "every manifest's ids: a rejection of one is not of an entry gone"
  );
});

test("a suite's state: its own manifest, report and queue; the project's lock and running check", (t) => {
  const S = project(t);
  const R = /** @type {ProjectState} */ (suiteOf(S, 'responsive'));
  assert.equal(baseOf(R), S);
  assert.equal(baseOf(S), S);
  assert.deepEqual(suiteTag(R), { suite: 'responsive' });
  assert.deepEqual(suiteTag(S), {});
  assert.equal(R.checkPath, join(S.P.store.reports, 'check-responsive.json'));
  assert.notEqual(R.queued, S.queued);
  assert.equal(R.name, 'web');
  // Shared: written through to the project.
  assert.equal(R.lock, S.lock);
  R.lock = null;
  assert.equal(S.lock, null);
  R.running = null;
  assert.equal(S.running, null);
  // Its own: the project's stay.
  R.manifest = /** @type {any} */ ({ stories: [entry('button--primary@dark-390')] });
  R.error = 'bad';
  delete R.error;
  assert.equal(R.error, undefined);
  assert.equal(S.manifest.stories[0].id, 'button--primary');
  // With no check running, each lookup asks for the suite's run manifest (loaded again only once
  // its file changed: the test below).
  let loads = 0;
  R.reload = () => {
    loads++;
  };
  suiteOf(S, 'responsive');
  assert.equal(loads, 1);
  S.running = Promise.resolve();
  suiteOf(S, 'responsive');
  assert.equal(loads, 1, 'a running check keeps the manifest it started with');
});

test('the queue: every suite counts, and the next run is the one that ran, its project, a suite', (t) => {
  const S = project(t);
  const R = /** @type {ProjectState} */ (suiteOf(S, 'responsive'));
  const M = /** @type {ProjectState} */ (suiteOf(S, 'matrix'));
  assert.equal(nextQueued(S), null);
  M.queued.add('button--primary@mobile');
  R.queued.add('button--primary@dark-390');
  assert.equal(queuedCount(S), 2);
  assert.equal(nextQueued(R), R);
  R.queued.clear();
  assert.equal(nextQueued(R), M);
  S.queued.add('button--primary');
  assert.equal(nextQueued(R), S, 'the project before another suite');
});

test("a check's projects for a suite: those that have it; 404 when none does", (t) => {
  const A = project(t, 'a');
  const B = project(t, 'b');
  /** @type {any} */ (B.P.config).suites = {};
  assert.deepEqual(suiteTargets([A, B], {}), [A, B]);
  assert.deepEqual(
    suiteTargets([A, B], { suite: 'later' }).map((x) => [x.name, x.suite]),
    [['a', 'later']]
  );
  // B has a manifest.matrix.json in its store too.
  assert.deepEqual(
    suiteTargets([A, B], { suite: 'matrix' }).map((x) => [x.name, x.suite]),
    [
      ['a', 'matrix'],
      ['b', 'matrix'],
    ]
  );
  assert.throws(
    () => suiteTargets([A, B], { suite: 'gone' }),
    (/** @type {Error & { status?: number }} */ e) =>
      e.status === 404 && e.message === 'no project has a suite "gone"'
  );
  assert.throws(
    () => suiteTargets([A], { suite: 'gone' }),
    (/** @type {Error & { status?: number }} */ e) =>
      e.status === 404 && e.message.startsWith('project "a" has no suite "gone"')
  );
});

test("a check of the project's manifest knows every suite's entries", (t) => {
  const S = project(t);
  // The project's own manifest and an unreadable one are not suites' entries.
  writeFileSync(S.P.manifestPath(), JSON.stringify({ stories: [entry('button--primary')] }));
  writeFileSync(join(S.P.store.root, 'manifest.broken.json'), '{');
  assert.deepEqual(
    suiteManifestEntries(/** @type {any} */ (S.P))
      .map((e) => e.id)
      .sort(),
    ['button--primary@dark-1280', 'button--primary@dark-390', 'button--primary@mobile']
  );
  assert.deepEqual(
    suiteManifestEntries(/** @type {any} */ ({ store: { root: join(S.P.store.root, 'none') } })),
    []
  );
});

test("an id in more than one manifest: judged on the targeted manifest's own row and the render", (t) => {
  const S = project(t);
  // A mode suite with every mode repeats the project's default-mode id.
  writeFileSync(
    S.P.manifestPath('matrix'),
    JSON.stringify({ stories: [entry('button--primary'), entry('button--primary@mobile')] })
  );
  const id = 'button--primary';
  assert.deepEqual(manifestsWith(S, id), [null, 'matrix']);
  // No suite: the project's manifest, as before.
  assert.equal(forRequest(S, { id }), S);
  const M = forRequest(S, { id, suite: 'matrix' });
  assert.equal(M.suite, 'matrix');
  assert.throws(
    () => forRequest(S, { id, suite: 'responsive' }),
    (/** @type {Error & { status?: number }} */ e) =>
      e.status === 404 && e.message === 'button--primary is not in suite responsive'
  );
  const latest = join(S.P.store.root, 'renders', 'latest');
  mkdirSync(latest, { recursive: true });
  /** @type {any} */ (S.P.store).latest = latest;
  /** @param {string} bytes the render on disk */
  const render = (bytes) => writeFileSync(join(latest, `${id}.png`), bytes);
  const sha = (/** @type {string} */ bytes) => createHash('sha256').update(bytes).digest('hex');
  /** @param {string} file @param {Record<string, unknown> | null} row */
  const report = (file, row) =>
    writeFileSync(
      join(S.P.store.reports, file),
      JSON.stringify({ rows: row ? [{ id, ...row }] : [] })
    );
  /** @param {ProjectState} X @param {RegExp} why */
  const refused = (X, why) =>
    assert.throws(
      () => refuseOtherRender(X, id),
      (/** @type {Error & { status?: number }} */ e) => e.status === 409 && why.test(e.message)
    );
  const other = /the render on disk is not the one its verdict in manifest\.json is about/;
  // The project's check rendered it: its row is about the bytes on disk.
  render('main');
  report('check.json', { renderSha256: sha('main') });
  refuseOtherRender(S, id);
  // The suite's check rendered it again, whatever the times say: the project's verdict is not about it.
  render('suite');
  report('check-matrix.json', { renderSha256: sha('suite') });
  refused(S, other);
  refuseOtherRender(M, id);
  // Back to the project's render: decided there again; the suite's verdict is not about it.
  render('main');
  refuseOtherRender(S, id);
  refused(M, /verdict in manifest\.matrix\.json is about/);
  // No row in the targeted report, a row without the hash (an earlier pxsig), no render on disk.
  report('check-matrix.json', null);
  refused(M, /has no verdict in manifest\.matrix\.json, and another manifest renders this id too/);
  report('check.json', { checkedAt: '2026-12-01T00:00:00Z' });
  refused(S, other);
  report('check.json', { renderSha256: sha('main') });
  rmSync(join(latest, `${id}.png`));
  refused(S, other);
  // A failed render's row is about the failure: let through (approve refuses it itself).
  report('check.json', { error: 'Storybook error page' });
  refuseOtherRender(S, id);
  // An id in one manifest: never refused here.
  refuseOtherRender(S, 'button--primary@dark-390');
  // Waiting in any queue of the project is seen from every state.
  assert.equal(queuedAnywhere(S, id), false);
  M.queued.add(id);
  assert.equal(queuedAnywhere(S, id), true);
  assert.equal(queuedAnywhere(M, id), true);
});

test('a config suite name that is no file name is not a suite', (t) => {
  const S = project(t);
  /** @type {any} */ (S.P.config).suites = { '../x': {}, 'a/b': {}, ok: {} };
  assert.deepEqual(suiteNames(S), ['ok', 'matrix', 'responsive']);
});

test('a suite manifest with an unsafe sig gives the dashboard none of its entries', (t) => {
  const S = project(t);
  // The clock 3 s on: the file has settled, so its checked read is kept (files.mjs `keptKey`).
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3000 });
  const first = manifestOf(S, 'matrix');
  assert.equal(first?.stories[0].id, 'button--primary@mobile');
  assert.equal(manifestOf(S, 'matrix'), first, 'an unchanged file is not read again');
  t.mock.timers.reset();
  writeFileSync(
    S.P.manifestPath('matrix'),
    JSON.stringify({ version: 2, stories: [{ id: 'button--primary@mobile', sig: '/etc/x.psig' }] })
  );
  // pages.mjs serves a baseline at the sig of the entry entryIn finds.
  assert.equal(entryIn(S, 'button--primary@mobile'), undefined);
});

test("a suite's run manifest is written again only once its manifest file or the store lock changes", (t) => {
  const root = tempDir('serve-suites-ws', t);
  mkdirSync(join(root, '.git'));
  writeFileSync(join(root, 'pxsig.config.json'), JSON.stringify({ srcRoot: 'src' }));
  const ws = findWorkspace({ cwd: root, env: {} });
  const P = loadProject(ws, ws.projects[0], { env: {} });
  mkdirSync(P.store.reports, { recursive: true });
  const write = (/** @type {string[]} */ ids) =>
    writeFileSync(
      P.manifestPath('wide'),
      JSON.stringify({
        version: 2,
        stories: ids.map((id) => ({ id, sig: `.pxsig/baselines/${id}.psig` })),
      })
    );
  write(['a--b@wide']);
  const S = /** @type {ProjectState} */ (
    /** @type {unknown} */ ({
      name: 'web',
      P,
      manifest: { stories: [] },
      queued: new Set(),
      batches: new Map(),
      running: null,
      lock: { held: true },
    })
  );
  // The clock 3 s on: the file has settled, so its stat is kept (files.mjs `keptKey`).
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3000 });
  const R = /** @type {ProjectState} */ (suiteOf(S, 'wide'));
  const first = R.manifest;
  assert.deepEqual(
    first.stories.map((e) => e.id),
    ['a--b@wide']
  );
  assert.equal(R.runPath, join(P.store.reports, '.run', 'manifest.wide.json'));
  suiteOf(S, 'wide');
  assert.equal(R.manifest, first, 'an unchanged file is not loaded again');
  // Without the lock, the server writes its run manifests in a temporary folder of its own.
  t.after(() =>
    rmSync(join(tmpdir(), `pxsig-serve-${process.pid}`), { recursive: true, force: true })
  );
  S.lock = null;
  suiteOf(S, 'wide');
  assert.notEqual(R.manifest, first, 'the lock let go: loaded again, outside the store');
  assert.notEqual(R.runPath, join(P.store.reports, '.run', 'manifest.wide.json'));
  S.lock = /** @type {any} */ ({ held: true });
  t.mock.timers.reset();
  write(['a--b@wide', 'c--d@wide']);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3000 });
  suiteOf(S, 'wide');
  assert.deepEqual(
    R.manifest.stories.map((e) => e.id),
    ['a--b@wide', 'c--d@wide']
  );
  // A manifest that does not load is tried again on each lookup, and says why meanwhile.
  writeFileSync(P.manifestPath('wide'), '{');
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3000 });
  suiteOf(S, 'wide');
  assert.match(String(R.error), /no readable manifest/);
  write(['a--b@wide']);
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3000 });
  suiteOf(S, 'wide');
  assert.equal(R.error, undefined);
});
