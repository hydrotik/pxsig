/**
 * serve-suites.test.mjs — a project's suites in the server (src/serve/suites.mjs), on stand-in
 * project states: which suites a project has, the state a request means (a suite named, or the
 * suite whose manifest has the id), what a suite's state keeps of its own and what it shares with
 * its project (the store lock, the running check), and the queue across them. Also the suites'
 * entries a check of the project's manifest keeps the decisions of (lib/workspace `suiteManifestEntries`).
 *
 *   node --test packages/pxsig/test/serve-suites.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  baseOf,
  entryIn,
  forRequest,
  knownIds,
  manifestsWith,
  nextQueued,
  queuedAnywhere,
  queuedCount,
  suiteNames,
  suiteOf,
  suiteTag,
  suiteTargets,
  suitesData,
} from '../src/serve/suites.mjs';
import { suiteManifestEntries } from '../src/lib/workspace.mjs';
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
        store: { root, reports },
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

test('a request means the suite it names, or the one whose manifest has its id', (t) => {
  const S = project(t);
  assert.equal(forRequest(S, {}), S);
  assert.equal(forRequest(S, { id: 'button--primary' }), S, "the project's own id");
  assert.equal(forRequest(S, { id: 'no--such' }), S, 'an unknown id: the project (its 404)');
  const r = forRequest(S, { id: 'button--primary@dark-390' });
  assert.equal(r.suite, 'responsive');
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
  // With no check running, the suite's run manifest is loaded on each lookup.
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

test('an id in more than one manifest: a decision names the one it is judged in', (t) => {
  const S = project(t);
  // A mode suite with every mode repeats the project's default-mode id.
  writeFileSync(
    S.P.manifestPath('matrix'),
    JSON.stringify({ stories: [entry('button--primary'), entry('button--primary@mobile')] })
  );
  const id = 'button--primary';
  assert.deepEqual(manifestsWith(S, id), [null, 'matrix']);
  for (const body of [{ id }, { story: id }])
    assert.throws(
      () => forRequest(S, body),
      (/** @type {Error & { status?: number }} */ e) =>
        e.status === 409 &&
        e.message.includes('is in more than one manifest (manifest.json, manifest.matrix.json)')
    );
  assert.equal(forRequest(S, { id, suite: 'matrix' }).suite, 'matrix');
  assert.equal(forRequest(S, { id, suite: null }), S, 'null: the project manifest');
  assert.throws(
    () => forRequest(S, { id, suite: 'responsive' }),
    (/** @type {Error & { status?: number }} */ e) =>
      e.status === 404 && e.message === 'button--primary is not in suite responsive'
  );
  // Waiting in any queue of the project refuses a decision on it, whichever state decides.
  const M = /** @type {ProjectState} */ (suiteOf(S, 'matrix'));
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
