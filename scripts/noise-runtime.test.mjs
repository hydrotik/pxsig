/**
 * noise-runtime.test.mjs — tools/lib/noise-runtime.mjs: the runtime gate's false positives on runs
 * of the same stories, from the rows a check writes (fixture rows, no render).
 *
 *   node --test scripts/noise-runtime.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  clearRun,
  runtimeMarkdown,
  runtimeRecord,
  runtimeScenario,
  runtimeTotals,
  signals,
  verdict,
} from '../tools/lib/noise-runtime.mjs';
import { cell, changedErrors, rateOf, readRecord, recordFile } from '../tools/lib/noise-shared.mjs';

/** @typedef {import('../tools/lib/noise-shared.mjs').RuntimeRecord} RuntimeRecord */
/** @typedef {import('../packages/pxsig/src/types.js').RuntimeSignals} RuntimeSignals */

const boom = { source: /** @type {const} */ ('exception'), message: 'TypeError: x is undefined' };
const late = { source: /** @type {const} */ ('console'), message: 'Failed to load the price list' };
const key = { source: /** @type {const} */ ('react'), message: 'Each child in a list needs a key' };

/** @param {Record<string, RuntimeSignals | undefined>} rows @returns {RuntimeRecord} */
const record = (rows) =>
  runtimeRecord({
    rows: Object.entries(rows).map(([id, runtime]) => (runtime ? { id, runtime } : { id })),
  });

test("runtimeRecord keeps each checked row's id and runtime, and the summary's counts", () => {
  const r = runtimeRecord({
    summary: { runtimeErrors: 1, runtimeWarnings: 0, runtimeGate: 'enforce' },
    rows: [
      { id: 'a', runtime: { errors: [boom], warnings: [] } },
      { id: 'b' },
      { id: 'c', skipped: true, runtime: { errors: [boom], warnings: [] } },
    ],
  });
  assert.deepEqual(r, {
    summary: { runtimeErrors: 1, runtimeWarnings: 0, runtimeGate: 'enforce' },
    rows: [{ id: 'a', runtime: { errors: [boom], warnings: [] } }, { id: 'b' }],
  });
  // A check whose pages said nothing leaves the summary's runtime keys out.
  assert.deepEqual(runtimeRecord({ rows: [] }).summary, {
    runtimeErrors: 0,
    runtimeWarnings: 0,
    runtimeGate: null,
  });
});

test('signals counts the messages not listed, and keeps long tasks, unread and cut apart', () => {
  const s = signals({
    errors: [late, boom],
    warnings: [key],
    more: { errors: 2, warnings: 1 },
    longTasks: { count: 3, longestMs: 140 },
    unread: true,
  });
  assert.deepEqual(s, {
    errors: ['console: Failed to load the price list', 'exception: TypeError: x is undefined'],
    errorCount: 4,
    warnings: ['react: Each child in a list needs a key'],
    warningCount: 2,
    longTasks: 3,
    longestMs: 140,
    unread: true,
    cut: true,
  });
  assert.equal(signals(undefined).errorCount, 0);
  assert.equal(signals(undefined).cut, false);
});

test("signals and runtimeRecord count a row's errors as the gate does (packages/pxsig/test/fixtures/runtime-counts.json)", () => {
  /** @type {{ cases: { why: string, row: { id: string, skipped?: boolean, runtime?: RuntimeSignals }, counts: [number, number] }[] }} */
  const { cases } = JSON.parse(
    readFileSync(
      new URL('../packages/pxsig/test/fixtures/runtime-counts.json', import.meta.url),
      'utf8'
    )
  );
  assert.ok(cases.length >= 6);
  for (const c of cases) {
    // A skipped row is not kept, so it counts for nothing.
    const kept = runtimeRecord({ rows: [c.row] }).rows[0];
    const s = signals(kept?.runtime);
    // The gate's warnings: the warnings, every long task, and a page not read.
    const warnings = s.warningCount + s.longTasks + (s.unread ? 1 : 0);
    assert.deepEqual([s.errorCount, warnings], c.counts, c.why);
  }
});

test('verdict: an error one run has and the other did not is a false positive, either way', () => {
  const none = signals(undefined);
  const e1 = signals({ errors: [boom], warnings: [] });
  const e2 = signals({ errors: [late], warnings: [] });
  const both = signals({ errors: [boom, late], warnings: [] });
  const w = signals({ errors: [], warnings: [key] });
  assert.equal(verdict(none, e1), 'fp');
  assert.equal(verdict(e1, e2), 'fp');
  assert.equal(verdict(e1, both), 'fp');
  // A's error that B did not have counts the same as B's that A did not.
  assert.equal(verdict(both, e1), 'fp');
  assert.equal(verdict(e1, none), 'fp');
  assert.deepEqual(changedErrors(e1, both), ['console: Failed to load the price list']);
  assert.deepEqual(changedErrors(both, e1), ['console: Failed to load the price list']);
  // B's that A lacks first, then A's that B lacks; each message once.
  assert.deepEqual(changedErrors({ errors: ['x', 'y', 'y'] }, { errors: ['z', 'x', 'z'] }), [
    'z',
    'y',
  ]);
  assert.equal(verdict(e1, signals({ errors: [boom], warnings: [] })), 'consistent');
  // Only the messages are compared: more past the first 10 is no new error.
  assert.equal(
    verdict(e1, signals({ errors: [boom], warnings: [], more: { errors: 1, warnings: 0 } })),
    'consistent'
  );
  assert.equal(verdict(e1, signals({ errors: [boom], warnings: [key] })), 'consistent');
  assert.equal(verdict(none, w), 'alerts');
  assert.equal(verdict(signals({ errors: [], warnings: [], unread: true }), none), 'alerts');
  assert.equal(verdict(none, none), null);
});

test('verdict: a page not read in full counts for what it said, not for what it did not', () => {
  const e1 = signals({ errors: [boom], warnings: [] });
  const unread = signals({ errors: [], warnings: [], unread: true });
  assert.equal(verdict(e1, unread), 'alerts');
  assert.equal(verdict(unread, e1), 'alerts');
  // Read in part, it said an error the page read in full did not have: either way.
  const part = signals({ errors: [late], warnings: [], unread: true });
  assert.equal(verdict(e1, part), 'fp');
  assert.equal(verdict(part, e1), 'fp');
  assert.deepEqual(changedErrors(e1, part), ['console: Failed to load the price list']);
  // What it said, the other said too: no evidence of the rest.
  assert.equal(verdict(signals({ errors: [boom, late], warnings: [] }), part), 'alerts');
  // Read in full in neither run: not compared.
  assert.equal(changedErrors(part, unread), null);
  assert.equal(verdict(part, unread), 'alerts');
});

test('verdict: a list cut at 10 counts for what it lists, as a page not read in full does', () => {
  // One message listed stands for the 10 a cut list keeps.
  const more = { errors: 1, warnings: 0 };
  const e1 = signals({ errors: [boom], warnings: [] });
  // Cut: boom may be past its 10th, so its lacking boom is no evidence; late, which it lists and
  // e1 lacks, is.
  const cut = signals({ errors: [late], warnings: [], more });
  assert.equal(cut.cut, true);
  assert.deepEqual(changedErrors(e1, cut), ['console: Failed to load the price list']);
  assert.deepEqual(changedErrors(signals({ errors: [boom, late], warnings: [] }), cut), []);
  assert.equal(verdict(signals({ errors: [boom, late], warnings: [] }), cut), 'consistent');
  // Both cut, different lists: not compared, an alert.
  const cut2 = signals({ errors: [boom], warnings: [], more });
  assert.equal(changedErrors(cut, cut2), null);
  assert.equal(verdict(cut, cut2), 'alerts');
  // Both cut, the same list: compared, consistent (a story's own long run of errors).
  assert.deepEqual(changedErrors(cut, signals({ errors: [late], warnings: [], more })), []);
  assert.equal(verdict(cut, signals({ errors: [late], warnings: [], more })), 'consistent');
  // Cut and not read in full, the same list: not compared.
  const part = signals({ errors: [late], warnings: [], unread: true });
  assert.equal(changedErrors(cut, part), null);
});

test('runtimeScenario counts false positives only where the pixels pass', () => {
  const A = record({
    clean: undefined,
    flaky: undefined,
    pixelFail: undefined,
    same: { errors: [boom], warnings: [] },
    plus: { errors: [boom], warnings: [] },
    gone: { errors: [late], warnings: [] },
    slow: undefined,
    // Not read in A only, and A said nothing: an alert, whatever B said.
    unreadA: { errors: [], warnings: [], unread: true },
    partB: undefined,
    neither: { errors: [late], warnings: [], unread: true },
    // Cut at 10 in both runs: the same listed messages are compared; different ones are not.
    cutSame: { errors: [boom], warnings: [], more: { errors: 1, warnings: 0 } },
    cutDiff: { errors: [boom], warnings: [], more: { errors: 1, warnings: 0 } },
    onlyA: undefined,
  });
  const B = record({
    clean: undefined,
    flaky: { errors: [late], warnings: [] },
    pixelFail: { errors: [boom], warnings: [] },
    same: { errors: [boom], warnings: [] },
    // Listed first is an error A had too; the one A lacks is the one the report names.
    plus: { errors: [late, boom], warnings: [] },
    gone: undefined,
    slow: { errors: [], warnings: [key], longTasks: { count: 2, longestMs: 90.4 }, unread: true },
    unreadA: { errors: [boom], warnings: [] },
    // Not read in B only, and B said an error A did not have: a false positive of B.
    partB: { errors: [boom], warnings: [], unread: true },
    neither: { errors: [boom], warnings: [], unread: true },
    cutSame: { errors: [boom], warnings: [], more: { errors: 1, warnings: 0 } },
    cutDiff: { errors: [late], warnings: [], more: { errors: 1, warnings: 0 } },
  });
  const ids = [
    'clean',
    'flaky',
    'pixelFail',
    'same',
    'plus',
    'gone',
    'slow',
    'unreadA',
    'partB',
    'neither',
    'cutSame',
    'cutDiff',
    'onlyA',
  ];
  const pixelPass = new Set(ids.filter((id) => id !== 'pixelFail'));
  const s = runtimeScenario(A, B, ids, pixelPass);
  // onlyA has no row in B. `neither` was read in full in no run, and cutDiff's two cut lists
  // differ: these two are not compared.
  assert.deepEqual([s.entries, s.compared], [12, 10]);
  assert.deepEqual(s.fp, {
    count: 4,
    ids: [
      'flaky: console: Failed to load the price list',
      'plus: console: Failed to load the price list',
      // In A, none in B: a false positive of A.
      'gone: console: Failed to load the price list',
      'partB: exception: TypeError: x is undefined',
    ],
  });
  assert.deepEqual(s.consistent, {
    count: 2,
    ids: [
      'same: exception: TypeError: x is undefined',
      'cutSame: exception: TypeError: x is undefined',
    ],
  });
  assert.deepEqual(
    { w: s.warnings, l: s.longTasks, ms: s.longestMs, u: s.unread },
    { w: 1, l: 1, ms: 90.4, u: 4 }
  );
  assert.deepEqual(
    s.stories.map((x) => [x.id, x.verdict, x.pixels]),
    [
      ['flaky', 'fp', true],
      ['pixelFail', 'fp', false],
      ['same', 'consistent', true],
      ['plus', 'fp', true],
      ['gone', 'fp', true],
      ['slow', 'alerts', true],
      ['unreadA', 'alerts', true],
      ['partB', 'fp', true],
      ['neither', 'alerts', true],
      ['cutSame', 'consistent', true],
      ['cutDiff', 'alerts', true],
    ]
  );
});

test('runtimeTotals: each run, every message with its runs, and the rate over the scenarios', () => {
  const r1 = record({ a: undefined, b: { errors: [boom], warnings: [key] } });
  const r2 = record({ a: { errors: [late], warnings: [] }, b: { errors: [boom], warnings: [] } });
  const r3 = record({ a: undefined, b: { errors: [boom], warnings: [], unread: true } });
  const both = new Set(['a', 'b']);
  const scenarios = [
    { suite: 'example', runtime: runtimeScenario(r1, r2, ['a', 'b'], both) },
    { suite: 'example', runtime: runtimeScenario(r1, r3, ['a', 'b'], both) },
    { suite: 'dashboard', runtime: null },
  ];
  const t = runtimeTotals(
    [
      { suite: 'example', platform: 'linux-x64', run: 'linux-a/run1', record: r1 },
      { suite: 'example', platform: 'linux-x64', run: 'linux-a/run2', record: r2 },
      { suite: 'example', platform: 'linux-x64', run: 'linux-b/run1', record: r3 },
    ],
    scenarios
  );
  // r1 → r3: r3's b, not read in full, said only what r1's b said: compared, no false positive.
  assert.deepEqual(t.rate, { fp: 1, compared: 4, scenarios: 2, pct: 25 });
  assert.deepEqual(
    rateOf([null], () => ({ fp: 0, compared: 0 })),
    { fp: 0, compared: 0, scenarios: 0, pct: 0 }
  );
  assert.deepEqual(
    t.runs.map((x) => [x.run, x.entries, x.errors, x.warnings, x.unread]),
    [
      ['linux-a/run1', 2, 1, 1, 0],
      ['linux-a/run2', 2, 2, 0, 0],
      ['linux-b/run1', 2, 1, 0, 1],
    ]
  );
  assert.deepEqual(
    t.messages.map((m) => [m.kind, m.source, m.message, m.runs, m.of, m.stories, m.flaky]),
    [
      ['error', 'console', 'Failed to load the price list', 1, 3, 1, true],
      ['error', 'exception', 'TypeError: x is undefined', 3, 3, 1, false],
      ['warning', 'react', 'Each child in a list needs a key', 1, 3, 1, true],
    ]
  );
});

test('flaky is per platform: a message on every run of one OS and none of another is not', () => {
  const mac = record({ a: { errors: [boom], warnings: [] } });
  const linux = record({ a: undefined });
  const run = (/** @type {string} */ platform, /** @type {string} */ r, rec = mac) => ({
    suite: 'example',
    platform,
    run: r,
    record: rec,
  });
  const steady = runtimeTotals(
    [
      run('darwin-arm64', 'macos-a/run1'),
      run('darwin-arm64', 'macos-a/run2'),
      run('linux-x64', 'linux-a/run1', linux),
      run('linux-x64', 'linux-a/run2', linux),
    ],
    []
  ).messages[0];
  assert.deepEqual(
    { runs: steady.runs, of: steady.of, platforms: steady.platforms, flaky: steady.flaky },
    { runs: 2, of: 4, platforms: [{ platform: 'darwin-arm64', runs: 2, of: 2 }], flaky: false }
  );
  const flaky = runtimeTotals(
    [
      run('darwin-arm64', 'macos-a/run1'),
      run('darwin-arm64', 'macos-a/run2', linux),
      run('linux-x64', 'linux-a/run1', linux),
    ],
    []
  ).messages[0];
  assert.deepEqual(flaky.platforms, [{ platform: 'darwin-arm64', runs: 1, of: 2 }]);
  assert.equal(flaky.flaky, true);
  // A platform with one run that says it: 1 of 1, not flaky.
  const single = runtimeTotals(
    [run('win32-x64', 'windows-a/run1'), run('linux-x64', 'linux-a/run1', linux)],
    []
  ).messages[0];
  assert.deepEqual(single.platforms, [{ platform: 'win32-x64', runs: 1, of: 1 }]);
  assert.equal(single.flaky, false);
  // Every run of one platform, some of another's: flaky.
  const mixed = runtimeTotals(
    [
      run('darwin-arm64', 'macos-a/run1'),
      run('darwin-arm64', 'macos-a/run2'),
      run('linux-x64', 'linux-a/run1'),
      run('linux-x64', 'linux-a/run2', linux),
    ],
    []
  ).messages[0];
  assert.deepEqual(mixed.platforms, [
    { platform: 'darwin-arm64', runs: 2, of: 2 },
    { platform: 'linux-x64', runs: 1, of: 2 },
  ]);
  assert.equal(mixed.flaky, true);
});

test('a message said twice in B is one message: new only when A never said it', () => {
  const once = record({ a: { errors: [boom], warnings: [] } });
  const twice = record({ a: { errors: [boom, boom], warnings: [] } });
  const none = record({ a: undefined });
  const pass = new Set(['a']);
  assert.equal(runtimeScenario(once, twice, ['a'], pass).fp.count, 0);
  assert.equal(runtimeScenario(once, twice, ['a'], pass).consistent.count, 1);
  assert.deepEqual(runtimeScenario(none, twice, ['a'], pass).fp, {
    count: 1,
    ids: ['a: exception: TypeError: x is undefined'],
  });
  // Counted once per run, on one story.
  const m = runtimeTotals(
    [{ suite: 'example', platform: 'linux-x64', run: 'l/run1', record: twice }],
    []
  ).messages[0];
  assert.deepEqual([m.runs, m.of, m.stories], [1, 1, 1]);
});

test('runtimeMarkdown: the rate, the tables and the false positives; or why there are none', () => {
  assert.match(runtimeMarkdown(null, []).join('\n'), /Not recorded/);
  const A = record({ a: undefined });
  const B = record({ a: { errors: [{ source: 'console', message: 'a | b' }], warnings: [] } });
  const runtime = runtimeScenario(A, B, ['a'], new Set(['a']));
  const scenarios = [{ suite: 'example', kind: 'same machine', a: 'm/run1', b: 'm/run2', runtime }];
  const t = runtimeTotals(
    [
      { suite: 'example', platform: 'linux-x64', run: 'm/run1', record: A },
      { suite: 'example', platform: 'linux-x64', run: 'm/run2', record: B },
    ],
    scenarios
  );
  const md = runtimeMarkdown(t, scenarios).join('\n');
  assert.match(md, /\*\*1 of 1\*\* stories compared \(100\.00%, over 1 scenarios\)/);
  assert.match(
    md,
    /\| example \| same machine \| m\/run1 → m\/run2 \| 1 \| 1 \| 0 \| 0 \| 0 \| 0 \| 0 \|/
  );
  // A pipe in a message does not break the table.
  assert.match(
    md,
    /\| example \| error \| console: a \\\| b \| 1 of 2 \| linux-x64 1 of 2 \| 1 \| yes \|/
  );
  assert.match(
    md,
    /<summary>Runtime false positives<\/summary>\n\n- example m\/run1 → m\/run2: a: console: a \\\| b/
  );
});

test('readRecord reads the record of a kind beside a run folder, or null without one', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pxsig-noise-rt-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = join(dir, 'run1');
  assert.equal(readRecord(run, 'runtime'), null);
  const rec = record({ a: undefined });
  writeFileSync(recordFile(run, 'runtime'), JSON.stringify(rec));
  assert.equal(recordFile(run, 'runtime'), `${run}.runtime.json`);
  assert.equal(recordFile(run, 'page-errors'), `${run}.page-errors.json`);
  assert.deepEqual(readRecord(run, 'runtime'), rec);
  assert.equal(readRecord(run, 'page-errors'), null);
});

test('clearRun removes what render reads after a run, and keeps the manifest', (t) => {
  const store = mkdtempSync(join(tmpdir(), 'pxsig-noise-store-'));
  t.after(() => rmSync(store, { recursive: true, force: true }));
  mkdirSync(join(store, 'renders', 'latest'), { recursive: true });
  mkdirSync(join(store, 'reports', '.run'), { recursive: true });
  for (const f of [
    'manifest.json',
    'renders/latest/a.png',
    'reports/check.json',
    'reports/.run/manifest.json',
    'reports/history.ndjson',
  ])
    writeFileSync(join(store, f), '{}');
  clearRun(store);
  assert.equal(existsSync(join(store, 'renders')), false);
  assert.equal(existsSync(join(store, 'reports', 'check.json')), false);
  assert.equal(existsSync(join(store, 'reports', '.run', 'manifest.json')), false);
  assert.equal(existsSync(join(store, 'manifest.json')), true);
  assert.equal(existsSync(join(store, 'reports', 'history.ndjson')), true);
  // On a fresh store, nothing to remove.
  clearRun(join(store, 'none'));
});

test('a Markdown cell escapes backslashes before pipes, and folds line breaks', () => {
  assert.equal(cell('a|b'), 'a\\|b');
  assert.equal(cell('a\\|b'), 'a\\\\\\|b');
  assert.equal(cell('C:\\x'), 'C:\\\\x');
  assert.equal(cell('one\ntwo'), 'one two');
});
