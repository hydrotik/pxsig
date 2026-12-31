// Runtime signals (lib/runtime.mjs): a row's `runtime` from a page's read, two of them merged, its
// counts and lines, the runtime gate (an error fails even when the pixels pass; warnings never do;
// `off` fails nothing) and the renders `check --update` refuses. A page's messages:
// runtime-message.test.mjs; the page hook and the capture's reads: capture-runtime.test.mjs. In
// process.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  KEEP,
  mergeRuntime,
  readOf,
  rowRuntimeCounts,
  runtimeCounts,
  tailOf,
  runtimeLines,
  runtimeOf,
  runtimeRefused,
  runtimeText,
  UNREADABLE,
} from '../src/lib/runtime.mjs';
import { buildRow, summarize } from '../src/lib/rows.mjs';
import {
  checkCounts,
  checkEnforcementConfig,
  checkFindings,
  outcome,
  resolveEnforcement,
} from '../src/lib/enforcement.mjs';
import { proj } from './enforcement-helpers.mjs';
import { read } from './runtime-helpers.mjs';
/** @import { CheckRow, RuntimeRead, RuntimeSignals } from '../src/types.js' */

test("a row's runtime: nothing said is no key; errors and warnings capped, the rest counted", () => {
  assert.equal(runtimeOf(undefined), undefined);
  assert.equal(runtimeOf(read({})), undefined);
  /** @type {RuntimeRead['errors']} */
  const many = Array.from({ length: KEEP }, (_, i) => ({ source: 'console', parts: [`e${i}`] }));
  /** @type {RuntimeRead['errors'][number]} */
  const first = { source: 'exception', parts: ['TypeError: x is undefined'] };
  const rt = /** @type {RuntimeSignals} */ (
    runtimeOf(
      read({
        errors: [first, ...many].slice(0, KEEP),
        errorCount: 14,
        warnings: [{ source: 'console', parts: ['deprecated'] }],
        longTasks: 2,
        longestMs: 120.6,
      })
    )
  );
  assert.equal(rt.errors.length, KEEP);
  assert.deepEqual(rt.errors[0], { source: 'exception', message: 'TypeError: x is undefined' });
  assert.deepEqual(rt.warnings, [{ source: 'console', message: 'deprecated' }]);
  assert.deepEqual(rt.more, { errors: 4, warnings: 0 });
  assert.deepEqual(rt.longTasks, { count: 2, longestMs: 121 });
  assert.deepEqual(runtimeCounts(rt), { errors: 14, warnings: 3 });
  assert.deepEqual(runtimeCounts(undefined), { errors: 0, warnings: 0 });
  // A page not read is one warning.
  assert.deepEqual(runtimeCounts({ errors: [], warnings: [], unread: true }), {
    errors: 0,
    warnings: 1,
  });
  // Long tasks alone are a warning.
  assert.deepEqual(runtimeOf(read({ longTasks: 1, longestMs: 60 })), {
    errors: [],
    warnings: [],
    longTasks: { count: 1, longestMs: 60 },
  });
});

test("a read that is not the hook's shape is unread, never a throw", async () => {
  const ok = read({ errors: [{ source: 'console', parts: ['x'] }] });
  assert.deepEqual(readOf(ok), ok);
  const bad = [
    'x',
    42,
    [],
    { ...ok, errors: 'x' },
    { ...ok, warnings: undefined },
    { ...ok, errors: [{ source: 'console', parts: [42] }] },
    { ...ok, errors: [{ source: 'console', parts: 'x' }] },
    { ...ok, errors: [{ source: 'other', parts: ['x'] }] },
    { ...ok, errors: [null] },
    { ...ok, errorCount: '3' },
    { ...ok, errorCount: -1 },
    { ...ok, warningCount: 1.5 },
    { ...ok, longTasks: '3' },
    { ...ok, longTasks: Number.POSITIVE_INFINITY },
    { ...ok, longestMs: Number.NaN },
    { ...ok, longestMs: '60' },
  ];
  for (const b of bad) {
    assert.equal(readOf(b), null, JSON.stringify(b));
    assert.deepEqual(runtimeOf(b), { errors: [], warnings: [], unread: true }, JSON.stringify(b));
  }
  // Bounded as the hook bounds it: 10 messages, 8 parts of 1000 characters.
  const big = readOf(
    read({
      errors: Array.from({ length: 30 }, () => ({
        source: 'console',
        parts: Array.from({ length: 20 }, () => 'y'.repeat(5000)),
      })),
      errorCount: 30,
    })
  );
  assert.equal(big?.errors.length, KEEP);
  assert.equal(big?.errors[0].parts.length, 8);
  assert.equal(big?.errors[0].parts[0].length, 1000);
  // A part is cut on a code point, never inside an emoji's surrogate pair.
  const emoji = readOf(read({ errors: [{ source: 'console', parts: ['y'.repeat(999) + '😀'] }] }));
  assert.equal(emoji?.errors[0].parts[0], 'y'.repeat(999));
  assert.deepEqual(runtimeOf(UNREADABLE), { errors: [], warnings: [], unread: true });
  // A window that could not be read before a reload marks the last story unread, and asks for a
  // fresh page.
  assert.deepEqual(tailOf([UNREADABLE]), {
    runtime: { errors: [], warnings: [], unread: true },
    fresh: true,
  });
});

test("a switch's windows: added to the last story; one not in the hook's shape is unread and asks for a fresh page", () => {
  const ok = read({ warnings: [{ source: 'console', parts: ['late'] }] });
  assert.deepEqual(tailOf([]), { runtime: undefined, fresh: false });
  assert.deepEqual(tailOf([null, ok, undefined]), {
    runtime: { errors: [], warnings: [{ source: 'console', message: 'late' }] },
    fresh: false,
  });
  assert.deepEqual(tailOf([ok, { errors: 'x' }]), {
    runtime: {
      errors: [],
      warnings: [{ source: 'console', message: 'late' }],
      unread: true,
    },
    fresh: true,
  });
});

test("a row's runtime counts, as the engine counts them (test/fixtures/runtime-counts.json)", () => {
  /** @type {{ cases: { why: string, row: CheckRow, counts: [number, number] }[] }} */
  const { cases } = JSON.parse(
    readFileSync(new URL('fixtures/runtime-counts.json', import.meta.url), 'utf8')
  );
  assert.ok(cases.length >= 6);
  for (const c of cases) {
    const { errors, warnings } = rowRuntimeCounts(c.row);
    assert.deepEqual([errors, warnings], c.counts, c.why);
  }
  // What the check's summary counts: the rows, checked ones only.
  const s = summarize(cases.map((c) => c.row));
  assert.equal(s.runtimeErrors, cases.filter((c) => c.counts[0] > 0).length);
  assert.equal(s.runtimeWarnings, cases.filter((c) => c.counts[0] === 0 && c.counts[1] > 0).length);
});

const entry = { id: 'a--b@light', story: 'a--b', mode: 'light' };
const passing = { id: entry.id, pass: true, metrics: { ssim: 1 }, color: null };
const boom = /** @type {RuntimeSignals} */ ({
  errors: [{ source: 'exception', message: 'Error: boom' }],
  warnings: [],
});
const warned = /** @type {RuntimeSignals} */ ({
  errors: [],
  warnings: [{ source: 'console', message: 'careful' }],
});

test('the row carries the render’s runtime beside its verdict, which it does not change', () => {
  const row = buildRow(entry, passing, { png: null, ms: 1, runtime: boom }, null, {}, null);
  assert.equal(row.pass, true);
  assert.deepEqual(row.runtime, boom);
  assert.equal('runtime' in buildRow(entry, passing, { ms: 1 }, null, {}, null), false);
  const s = summarize([
    { ...row },
    { id: 'w', pass: true, runtime: warned },
    { id: 'q', pass: true },
    { id: 'skip', pass: true, skipped: true, runtime: boom },
  ]);
  assert.equal(s.runtimeErrors, 1);
  assert.equal(s.runtimeWarnings, 1);
  assert.equal('runtimeErrors' in summarize([{ id: 'q', pass: true }]), false);
});

test('the runtime gate: an error fails even when the pixels pass; warnings never; off fails nothing', () => {
  const rows = [
    { id: 'x', pass: true, runtime: boom },
    { id: 'y', pass: true, runtime: warned },
    { id: 'z', pass: true },
  ];
  const e = resolveEnforcement(proj(undefined), { env: {} });
  assert.equal(e.gates.runtime, 'enforce');
  const found = checkFindings(rows);
  assert.deepEqual(
    found.find((f) => f.gate === 'runtime'),
    { gate: 'runtime', exit: 1, count: 1, what: 'entry with runtime errors' }
  );
  const o = outcome(e, found);
  assert.equal(o.exit, 1);
  assert.deepEqual(o.enforcedFailures, [
    { gate: 'runtime', count: 1, what: 'entry with runtime errors' },
  ]);
  // Warnings only: the gate passes.
  assert.equal(outcome(e, checkFindings([rows[1], rows[2]])).exit, 0);
  // An approval accepts pixels, never an error; a row the run did not check counts for nothing.
  assert.equal(
    outcome(
      e,
      checkFindings([{ id: 'x', pass: false, approved: { at: 't', batch: 'b' }, runtime: boom }])
    ).exit,
    1
  );
  assert.equal(
    outcome(e, checkFindings([{ id: 'x', pass: true, skipped: true, runtime: boom }])).exit,
    0
  );
  // `off`: reported, failing nothing; `warn`: the advisory exit.
  const off = resolveEnforcement(proj({ gates: { runtime: 'off' } }), { env: {} });
  assert.equal(outcome(off, found).exit, 0);
  const warn = resolveEnforcement(
    proj({ gates: { runtime: 'warn' } }, { 'enforcement.gates.runtime': 'project config' }),
    { env: {} }
  );
  const w = outcome(warn, found);
  assert.equal(w.exit, 0);
  assert.equal(w.advisory, true);
  assert.equal(checkCounts(rows).runtimeErrors, 1);
  assert.equal(checkCounts(rows).a11yNew, 0, 'the a11y count is the a11y gate’s only');
  assert.doesNotThrow(() => checkEnforcementConfig({ gates: { runtime: 'off' } }));
  assert.throws(
    () => checkEnforcementConfig({ gates: { runtime: 'never' } }),
    /gates\.runtime must be/
  );
});

test('the check’s runtime lines and summary part', () => {
  const rows = [
    { id: 'x', pass: true, runtime: { ...boom, more: { errors: 2, warnings: 0 } } },
    { id: 'y', pass: true, runtime: warned },
    { id: 'z', pass: true },
  ];
  const lines = runtimeLines(rows);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^ {2}RUNTIME x +Error: boom \(\+2 more\)$/);
  assert.match(
    lines[1],
    /^\[check\] runtime: 1 entry with warnings only .*alerts, never a failure \(y\)$/
  );
  assert.match(runtimeLines(rows, { off: true }).join('\n'), /the runtime gate is off/);
  assert.deepEqual(runtimeLines([{ id: 'z', pass: true }]), []);
  assert.equal(runtimeText(rows), ' · runtime 3 errors, 1 warning');
  assert.equal(runtimeText([{ id: 'z', pass: true }]), '');
});

test('runtimeRefused: a render with a runtime error is no baseline, unless the gate is off', () => {
  const results = [
    { id: 'x', png: 'x.png', runtime: boom },
    { id: 'y', png: 'y.png', runtime: warned },
    { id: 'z', png: null, error: 'storybook-error: …', runtime: boom },
  ];
  assert.deepEqual(runtimeRefused(results, 'enforce'), [
    { id: 'x', why: 'runtime error: Error: boom' },
  ]);
  assert.deepEqual(runtimeRefused(results, 'off'), []);
  assert.equal(runtimeRefused(results, 'warn').length, 1);
});

test('two runtimes merged: lists capped with the rest counted, long tasks added, unread kept', () => {
  assert.equal(mergeRuntime(undefined, undefined), undefined);
  assert.equal(mergeRuntime(boom, undefined), boom);
  const tenErrors = /** @type {RuntimeSignals} */ ({
    errors: Array.from({ length: KEEP }, (_, i) => ({ source: 'console', message: `e${i}` })),
    warnings: [],
    more: { errors: 2, warnings: 0 },
    longTasks: { count: 1, longestMs: 80 },
  });
  const m = /** @type {RuntimeSignals} */ (
    mergeRuntime(tenErrors, {
      ...boom,
      warnings: warned.warnings,
      longTasks: { count: 2, longestMs: 120 },
      unread: true,
    })
  );
  assert.equal(m.errors.length, KEEP);
  assert.deepEqual(m.warnings, warned.warnings);
  assert.deepEqual(m.more, { errors: 3, warnings: 0 });
  assert.deepEqual(m.longTasks, { count: 3, longestMs: 120 });
  assert.equal(m.unread, true);
  assert.deepEqual(runtimeCounts(m), { errors: 13, warnings: 5 });
});
