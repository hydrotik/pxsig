/**
 * dashboard-fixtures.test.mjs — the dashboard's sample data (packages/dashboard/fixtures/
 * scenarios.mjs, which its flow tests and the locked screens render) against what a real
 * `GET /__pxsig/data` answers.
 *
 *   node --test packages/pxsig/test/dashboard-fixtures.test.mjs
 *
 * A fixture project is checked for real: once by `pxsig check` (the CLI writes check.json), then
 * by the server (`POST /__pxsig/check`, which rewrites it in its own shape), with the server's
 * integrity ledger, and one entry rejected through it with a reason (its packet written). Every key path the scenarios set must be
 * one the server sent in either answer, with the same JSON type, so a field renamed on the server
 * fails here instead of leaving the mocked dashboard green. Needs the Rust binary and Chromium;
 * skipped without them.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BUILD, SCENARIOS } from '../../dashboard/fixtures/scenarios.mjs';
import { pxsigSource, sourceFields } from '../src/lib/build-identity.mjs';
import { fixture, rustBin, tempDir } from './fixture.mjs';
import { fakeStorybook, needs, serve, src } from './server-helpers.mjs';

/**
 * A JSON value's shape, merged over many values: the types seen, an object's keys, an array's items.
 * @typedef {{ types: Set<string>, keys: Map<string, Shape>, items: Shape | null }} Shape
 */

/**
 * Objects keyed by data (ids, codes, modes, suites), not by field names: their keys merge into `*`.
 * Paths name array items `[]`.
 */
const MAPS = new Set([
  'sigs',
  'review',
  'a11yReview',
  'rejections.visual',
  'rejections.a11y',
  'scenarioSuites',
  'calibrationSuites',
  'check.envs',
  'check.manifest.modes',
  'check.manifest.gate',
  'integrity.summary.byCode',
  'integrity.summary.byStatus',
  'integrity.components[].counts',
  'bench.render.byConcurrency',
]);

/**
 * Top-level fields the server sends that no scenario sets; the dashboard renders without each.
 * A new one fails the test until a scenario sets it or it is listed here.
 */
const NOT_IN_SCENARIOS = new Set([
  'versions', // the top bar's tooltip and Help: "unknown" without it
  'gateCalibration', // a calibration run's output: none in a sample
  'calibrationSuites', // the same
  'approvals', // approvals.byStory: off unless set
  'source', // `dashboard-screens` only for pxsig's own screens
  'suites', // the suites' reports (serve/suites.mjs): no dashboard view reads them yet
]);

/** The engine's text labels, from src/ (ONLY_SOME_RUNS paths are read relative to it). */
const TEXT_RS = '../../../crates/pxsig-cli/src/batch/text.rs';
/** The engine's masks, the same way. */
const MASKS_RS = '../../../crates/pxsig-cli/src/batch/masks.rs';

/**
 * Fields the scenarios set that only some runs produce, so the fixture project's checks do not:
 * each names the source line that sets it, which must still be there.
 * @type {Record<string, [file: string, sets: RegExp]>}
 */
const ONLY_SOME_RUNS = {
  // A research run's scenario suites (tools/scenarios.mjs writes reports/scenarios-<suite>.json):
  // the fixture project has none, so the server sends an empty map.
  'scenarioSuites.*': ['report.mjs', /scenarioSuites: suites\(P, 'scenarios'\),/],
  // A failing entry whose retry render passes.
  'check.rows[].flaky': ['check/render.mjs', /\brow\.flaky = true;/],
  // React render counts: with `react.renders` on, or a Measure renders run.
  'check.rows[].renders': ['lib/rows.mjs', /\{ renders: rr\.renders \}/],
  // Runtime signals: a story whose page said something while it rendered; the stand-in's say nothing.
  'check.rows[].runtime': ['lib/rows.mjs', /\{ runtime: rr\.runtime \}/],
  // Within such a row (a stand-in's page may log a long task on a slow machine): more messages
  // than the row keeps, long tasks (none in a row whose page could not be read), and a page whose
  // messages could not be read.
  'check.rows[].runtime.more': [
    'lib/runtime.mjs',
    /\{ more: \{ errors: moreErrors, warnings: moreWarnings \} \}/,
  ],
  'check.rows[].runtime.longTasks': [
    'lib/runtime.mjs',
    /\{ longTasks: \{ count: long, longestMs: /,
  ],
  'check.rows[].runtime.unread': [
    'lib/capture/render.mjs',
    /\{ errors: \[\], warnings: \[\], unread: \/\*\* @type \{const\} \*\/ \(true\) \}/,
  ],
  // Beside the runtime counts, which only such a row brings.
  'check.summary.runtimeGate': ['check/report.mjs', /\{ runtimeGate: /],
  // Text labels compared (a baseline approved with text capture on, and a render from its
  // environment) or a record not read: the fixture's baselines have no text record, so its rows
  // say `no-baseline`. The engine writes both (crates/pxsig-cli/src/batch/text.rs).
  ...Object.fromEntries(
    ['kind', 'kinds', 'counts', 'outsidePx', 'insidePx', 'changes', 'changeCount'].map((k) => [
      `check.rows[].textDiff.${k}`,
      /** @type {[string, RegExp]} */ ([TEXT_RS, /let mut out = state\("compared"\);/]),
    ])
  ),
  'check.rows[].textDiff.error': [TEXT_RS, /m\.insert\("error"\.into\(\), json!\(msg\)\);/],
  // Masks: a render with a `data-volatile` element or a `capture.ignore` selector; the fixture
  // project has none. The engine writes them (crates/pxsig-cli/src/batch/masks.rs).
  'check.rows[].masks': [MASKS_RS, /v\["masks"\] = c\["masks"\]\.clone\(\);/],
  'check.rows[].masksCoverage': [MASKS_RS, /v\["masksCoverage"\] = c\["coverage"\]\.clone\(\);/],
  'check.rows[].masksLarge': [MASKS_RS, /v\["masksLarge"\] = json!\(big\);/],
  'check.rows[].masksChanged': [MASKS_RS, /v\["masksChanged"\] = ch;/],
  'check.rows[].masksBaseline': [MASKS_RS, /v\["masksBaseline"\] = json!\(list\(base\)\);/],
};

/** @returns {Shape} */
const blank = () => ({ types: new Set(), keys: new Map(), items: null });

/** @param {unknown} v */
const kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/**
 * Merge `v` into `into`.
 * @param {unknown} v
 * @param {string} path
 * @param {Shape} into
 * @returns {Shape}
 */
function shapeOf(v, path, into = blank()) {
  const k = kind(v);
  into.types.add(k);
  if (k === 'array')
    for (const x of /** @type {unknown[]} */ (v))
      into.items = shapeOf(x, `${path}[]`, into.items ?? blank());
  if (k === 'object')
    for (const [key, x] of Object.entries(/** @type {Record<string, unknown>} */ (v))) {
      const name = MAPS.has(path) ? '*' : key;
      into.keys.set(name, shapeOf(x, path ? `${path}.${name}` : name, into.keys.get(name)));
    }
  return into;
}

/**
 * What the scenarios set that the server does not send, or sends as another type.
 * @param {Shape} fx the scenarios' shape
 * @param {Shape} live the server's
 * @param {string} path
 * @param {{ problems: string[], unverified: string[] }} out
 */
function compare(fx, live, path, out) {
  const fxTypes = [...fx.types].filter((t) => t !== 'null');
  const liveTypes = [...live.types].filter((t) => t !== 'null');
  if (!fxTypes.length) return;
  // The server sent only null here (no bench run, no calibration): nothing to compare against.
  if (!liveTypes.length) return void out.unverified.push(path);
  for (const t of fxTypes)
    if (!liveTypes.includes(t))
      out.problems.push(
        `${path}: a ${t} in the scenarios, a ${liveTypes.join(' or ')} from the server`
      );
  for (const [key, s] of fx.keys) {
    const p = path ? `${path}.${key}` : key;
    const l = live.keys.get(key);
    if (l) compare(s, l, p, out);
    else if (!Object.hasOwn(ONLY_SOME_RUNS, p))
      out.problems.push(`${p}: set by the scenarios, never sent by the server`);
  }
  if (fx.items && live.items) compare(fx.items, live.items, `${path}[]`, out);
}

/** The data `/__pxsig/data` answered after a CLI check, and after a server check. */
async function liveData() {
  const f = fixture();
  // The fixture's check.json is hand-written: only real checks write the report compared here.
  rmSync(join(f.px, 'reports', 'check.json'));
  const sb = await fakeStorybook(f.index.stories);
  try {
    const cfgPath = join(f.repo, 'pxsig.config.json');
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
    writeFileSync(cfgPath, JSON.stringify({ ...cfg, storybook: { url: sb.url } }));
    const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
    // Not spawnSync: the stand-in Storybook answers from this process's event loop.
    const child = spawn(process.execPath, [cli, 'check', '--all'], {
      cwd: f.repo,
      env: { ...f.env, PXSIG_BIN: rustBin, PXSIG_FORMAT: '', PXSIG_URL: 'http://127.0.0.1:1' },
    });
    let log = '';
    child.stdout.on('data', (d) => (log += d));
    child.stderr.on('data', (d) => (log += d));
    const [code] = await once(child, 'close');
    // 1: the stand-in's renders differ from the fixture's baselines; any other code is a failure.
    assert.ok(code === 0 || code === 1, `pxsig check: ${code}\n${log}`);
    // A dashboard build of this checkout, with its stamp, so the server sends `build` whether or
    // not the dashboard is built here (CI's Node job does not build it).
    const dash = tempDir('dash');
    mkdirSync(join(dash, 'assets'));
    writeFileSync(join(dash, 'index.html'), '<!doctype html>');
    const { version } = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8')
    );
    const source = sourceFields(pxsigSource());
    writeFileSync(
      join(dash, 'BUILD.json'),
      JSON.stringify({ ...BUILD, ...source, pxsig: version })
    );
    const S = await serve({ ...f, env: { ...f.env, PXSIG_DASHBOARD_DIR: dash } });
    try {
      const get = async (/** @type {string} */ what) => {
        const res = await fetch(`${S.url}/__pxsig/${what}`);
        assert.equal(res.status, 200, `${what}:\n${S.log()}`);
        return /** @type {Record<string, unknown>} */ (await res.json());
      };
      await get('integrity?fresh=1');
      const afterCli = await get('data');
      assert.equal((await S.post('check', { all: true })).status, 202, `server check:\n${S.log()}`);
      await S.idle();
      await get('integrity?fresh=1');
      // A decision with its reason, so the answer carries `review` with a note and an open
      // rejection (the rejected scenarios set them), once its packet is written.
      const rows = /** @type {{ rows: { id: string }[] }} */ ((await get('data')).check).rows;
      const id = rows[0].id;
      const note = 'the label moved';
      assert.equal((await S.post('reject', { id, note })).status, 200, `reject:\n${S.log()}`);
      /** @type {Record<string, unknown>} */
      let after = {};
      for (let i = 0; i < 100; i++) {
        after = await get('data');
        const r =
          /** @type {{ visual: Record<string, { packet: string | null, packetError?: string }> }} */ (
            after.rejections
          ).visual[id];
        if (r?.packet || r?.packetError) break;
        await new Promise((ok) => setTimeout(ok, 50));
      }
      return [afterCli, after];
    } finally {
      S.stop();
    }
  } finally {
    sb.close();
  }
}

test(
  "the dashboard's scenarios set only fields the server sends, with the server's types",
  { skip: needs },
  async () => {
    const answers = await liveData();
    const own = pxsigSource()?.commit;
    for (const d of answers) {
      assert.ok(d.check, 'a check report');
      assert.ok(d.integrity, 'an integrity ledger');
      assert.equal(/** @type {{ commit?: string }} */ (d.build)?.commit, own, 'its build');
    }
    const live = blank();
    for (const d of answers) shapeOf(d, '', live);
    const fx = blank();
    for (const make of Object.values(SCENARIOS)) shapeOf(make(), '', fx);

    /** @type {{ problems: string[], unverified: string[] }} */
    const out = { problems: [], unverified: [] };
    compare(fx, live, '', out);
    for (const key of live.keys.keys())
      if (!fx.keys.has(key) && !NOT_IN_SCENARIOS.has(key))
        out.problems.push(`${key}: sent by the server, set by no scenario (or NOT_IN_SCENARIOS)`);
    assert.deepEqual(out.problems, [], out.problems.join('\n'));
    for (const [p, [file, sets]] of Object.entries(ONLY_SOME_RUNS))
      assert.match(readFileSync(join(src, file), 'utf8'), sets, `${p}: no longer set in ${file}`);
    // Only the sections a sample project cannot produce go unchecked: a bench run, and the React
    // analysis' results (the fixture project has no React Compiler; react.json's shape is the
    // engine's, held by its own tests and lib/react/data.mjs's).
    assert.deepEqual(out.unverified, ['bench', 'react.status.off', 'react.report', 'react.source']);
  }
);
