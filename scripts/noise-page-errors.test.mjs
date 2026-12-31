/**
 * noise-page-errors.test.mjs — tools/lib/noise-page-errors.mjs: page exceptions that come and go
 * between runs of the dashboard's fixture screens, from the screens a dashboard check writes
 * (fixture screens, no render).
 *
 *   node --test scripts/noise-page-errors.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  pageErrorFile,
  pageErrorMarkdown,
  pageErrorRecord,
  pageErrorScenario,
  pageErrorTotals,
  readPageErrors,
  screenId,
} from '../tools/lib/noise-page-errors.mjs';

/** @typedef {import('../tools/lib/noise-page-errors.mjs').PageErrorRecord} PageErrorRecord */

const boom = 'TypeError: x is undefined';
const late = 'Error: the chart has no data';

/** @param {Record<string, string[]>} screens @returns {PageErrorRecord} */
const record = (screens) => ({
  screens: Object.entries(screens).map(([id, errors]) => ({ id, errors })),
});

test("pageErrorRecord keeps each screen's id and page errors; the id names feature, place, theme and width", () => {
  const r = pageErrorRecord({
    screens: [
      { feature: 'review.list', index: 0, theme: 'dark', errors: [boom] },
      { feature: 'review.list', index: 0, theme: 'light', errors: [] },
      { feature: 'shell.top-bar', index: 2, theme: 'dark', width: 390 },
    ],
  });
  assert.deepEqual(r, {
    screens: [
      { id: 'review.list__1__dark', errors: [boom] },
      { id: 'review.list__1__light', errors: [] },
      { id: 'shell.top-bar__3__dark__390px', errors: [] },
    ],
  });
  assert.equal(screenId({ feature: 'f', index: 4, theme: 'light' }), 'f__5__light');
  assert.deepEqual(pageErrorRecord({}), { screens: [] });
});

test('pageErrorScenario: page errors in one run and not the other are false positives, either way', () => {
  const A = record({
    clean: [],
    cameInB: [],
    goneInB: [late],
    same: [boom],
    plus: [boom],
    twice: [boom],
    onlyA: [boom],
  });
  const B = record({
    clean: [],
    cameInB: [late],
    goneInB: [],
    same: [boom],
    plus: [boom, late],
    // The same message said twice is one message.
    twice: [boom, boom],
  });
  const s = pageErrorScenario(A, B);
  // onlyA has no screen in B: not compared.
  assert.equal(s.screens, 6);
  assert.deepEqual(s.fp, {
    count: 3,
    ids: [`cameInB: ${late}`, `goneInB: ${late}`, `plus: ${late}`],
  });
  assert.deepEqual(s.consistent, { count: 2, ids: [`same: ${boom}`, `twice: ${boom}`] });
  assert.deepEqual([s.a, s.b], [4, 4]);
});

test('pageErrorTotals: each run, every message with its runs per platform, and the rate', () => {
  const r1 = record({ a: [], b: [boom] });
  const r2 = record({ a: [late], b: [boom] });
  const r3 = record({ a: [], b: [boom] });
  const scenarios = [
    { pageErrors: pageErrorScenario(r1, r2) },
    { pageErrors: pageErrorScenario(r1, r3) },
    { pageErrors: null },
  ];
  const t = pageErrorTotals(
    [
      { platform: 'linux-x64', run: 'linux-a/run1', record: r1 },
      { platform: 'linux-x64', run: 'linux-a/run2', record: r2 },
      { platform: 'linux-x64', run: 'linux-b/run1', record: r3 },
    ],
    scenarios
  );
  assert.deepEqual(t.rate, { fp: 1, compared: 4, scenarios: 2, pct: 25 });
  assert.deepEqual(t.runs, [
    { platform: 'linux-x64', run: 'linux-a/run1', screens: 2, withErrors: 1 },
    { platform: 'linux-x64', run: 'linux-a/run2', screens: 2, withErrors: 2 },
    { platform: 'linux-x64', run: 'linux-b/run1', screens: 2, withErrors: 1 },
  ]);
  assert.deepEqual(
    t.messages.map((m) => [m.message, m.runs, m.of, m.screens, m.flaky]),
    [
      [late, 1, 3, 1, true],
      [boom, 3, 3, 1, false],
    ]
  );
});

test('pageErrorMarkdown says what it measures, gives the rate and tables, or why there are none', () => {
  const none = pageErrorMarkdown(null, []).join('\n');
  assert.match(none, /Not recorded/);
  assert.match(
    none,
    /^Of the runtime gate's signals, .*: not its console errors, React warnings or long tasks\./m
  );
  const A = record({ a: [] });
  const B = record({ a: ['Error: a | b'] });
  const pageErrors = pageErrorScenario(A, B);
  const scenarios = [{ kind: 'same machine', a: 'm/run1', b: 'm/run2', pageErrors }];
  const t = pageErrorTotals(
    [
      { platform: 'linux-x64', run: 'm/run1', record: A },
      { platform: 'linux-x64', run: 'm/run2', record: B },
    ],
    scenarios
  );
  const md = pageErrorMarkdown(t, scenarios).join('\n');
  assert.match(md, /^### Page exceptions on the dashboard's screens/);
  assert.match(md, /\*\*1 of 1\*\* screens compared \(100\.00%, over 1 scenarios\)/);
  assert.match(md, /\| same machine \| m\/run1 → m\/run2 \| 1 \| 1 \| 0 \| 0 \| 1 \|/);
  assert.match(md, /\| m\/run2 \| 1 \| 1 \|/);
  assert.match(md, /\| Error: a \\\| b \| 1 of 2 \| linux-x64 1 of 2 \| 1 \| yes \|/);
  assert.match(
    md,
    /<summary>Page-exception false positives<\/summary>\n\n- m\/run1 → m\/run2: a: Error: a \\\| b/
  );
});

test('readPageErrors reads the record beside a run folder, or null without one', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pxsig-noise-pe-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = join(dir, 'run1');
  assert.equal(readPageErrors(run), null);
  const rec = record({ a: [boom] });
  writeFileSync(pageErrorFile(run), JSON.stringify(rec));
  assert.equal(pageErrorFile(run), `${run}.page-errors.json`);
  assert.deepEqual(readPageErrors(run), rec);
});
