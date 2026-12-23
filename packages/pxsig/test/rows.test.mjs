// lib/rows.mjs: check rows (render and engine errors, the color-rule guard, the render's sha256), dropStaleRows, summarize,
// storybookBroken, how the CLI counts and names failing rows (failingRows, failedText, failedLine),
// and withGate. No Rust, no server.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildRow,
  dropStaleRows,
  failedLine,
  failedText,
  failKind,
  failingRows,
  storybookBroken,
  summarize,
  withGate,
} from '../src/lib/rows.mjs';

const entry = { id: 'a-b--c', story: 'a-b--c', mode: 'dark' };
const manifest = { defaultMode: 'dark' };
const stale = {
  id: entry.id,
  pass: false,
  metrics: { ssim: 0.1 },
  reasons: ['ssim 0.1 < min 0.99'],
  // The engine records the color rule on every row it compared (null: it did not run).
  color: null,
};

test('a render error carries no comparison of the image it left behind, and is not a change', () => {
  const row = buildRow(
    entry,
    stale,
    { error: 'storybook-error: Vite error overlay: Failed to resolve import' },
    null,
    manifest
  );
  assert.equal(row.pass, false);
  assert.equal(row.changed, false);
  // A row with an error: `match` fails the test on anything else.
  assert.match(/** @type {string} */ (row.error), /Vite error overlay/);
  assert.equal(row.metrics, undefined, 'the stale metrics are dropped');
  assert.equal(row.reasons, undefined);
});

test('an engine error (identical renders across many entries) is not a change either', () => {
  const row = buildRow(
    entry,
    { ...stale, error: 'identical render to 40 other failing entries: …' },
    { ms: 5 },
    null,
    manifest
  );
  assert.equal(row.changed, false);
  assert.match(/** @type {string} */ (row.error), /identical render/);
});

test('a new entry and a real change are still reviewable', () => {
  const fresh = buildRow(
    entry,
    {
      id: entry.id,
      pass: false,
      error: 'no baseline sig (run baseline first): x.psig',
      code: 'no-baseline',
    },
    { ms: 5 },
    null,
    manifest
  );
  assert.equal(fresh.new, true);
  assert.equal(fresh.changed, true);
  assert.equal(fresh.error, null);
  const changed = buildRow(entry, stale, { ms: 5 }, null, manifest);
  assert.equal(changed.changed, true);
  assert.equal(changed.error, null);
  assert.deepEqual(changed.metrics, { ssim: 0.1 });
});

test('a verdict made without the color rule (an engine older than 0.7.7) is refused', () => {
  const { color: _color, ...old } = stale;
  assert.throws(
    () => buildRow(entry, old, { ms: 5 }, null, manifest),
    /a-b--c was checked by an engine without the color rule \(older than 0\.7\.7/
  );
  // Nothing compared (a new entry, a render error): nothing to refuse.
  const fresh = {
    id: entry.id,
    pass: false,
    error: 'no baseline sig (run baseline first): x.psig',
    code: /** @type {const} */ ('no-baseline'),
  };
  assert.equal(buildRow(entry, fresh, { ms: 5 }, null, manifest).new, true);
  assert.equal(
    buildRow(entry, old, { error: 'storybook-error: boom' }, null, manifest).pass,
    false
  );
});

test('rows for entries no longer in the manifest are dropped, and the summary follows', () => {
  const kept = buildRow(entry, { id: entry.id, pass: true }, { ms: 5 }, null, manifest);
  const gone = buildRow(
    { id: 'gone--story', mode: 'dark' },
    {
      id: 'gone--story',
      pass: false,
      error: 'no baseline sig (run baseline first): x.psig',
      code: 'no-baseline',
    },
    { ms: 5 },
    null,
    manifest
  );
  const check = { rows: [kept, gone], summary: { entries: 2, generatedBy: 'check' } };
  assert.deepEqual(dropStaleRows(check, { stories: [entry] }), ['gone--story']);
  assert.deepEqual(
    check.rows.map((r) => r.id),
    [entry.id]
  );
  assert.equal(check.summary.entries, 1);
  assert.equal(check.summary.generatedBy, 'check', 'other summary fields are kept');
});

test('an empty (unloaded) manifest drops nothing', () => {
  const check = {
    rows: [buildRow(entry, { id: entry.id, pass: true }, { ms: 5 }, null, manifest)],
    summary: {},
  };
  assert.deepEqual(dropStaleRows(check, { stories: [] }), []);
  assert.equal(check.rows.length, 1);
});

test('the summary counts real changes apart from new entries, render errors and approvals', () => {
  const rows = [
    { id: 'a', pass: true },
    { id: 'b', pass: false, changed: true },
    { id: 'c', pass: false, new: true },
    { id: 'd', pass: false, error: 'timeout' },
    { id: 'e', pass: false, changed: true, approved: { at: 'x', batch: 'b1' } },
  ];
  const s = summarize(rows);
  assert.equal(s.failed, 3, 'failed: not passing and not approved (new and errors included)');
  assert.equal(s.changed, 1, 'changed: a render that differs from its baseline, undecided');
  assert.equal(s.approved, 1);
});

test('Storybook is broken only when many renders hit its error page, not when one story throws', () => {
  assert.equal(storybookBroken(1, 1), false, 'a story checked alone that throws is its own error');
  assert.equal(storybookBroken(2, 2), false);
  assert.equal(storybookBroken(3, 3), true);
  assert.equal(storybookBroken(3, 10), false);
  assert.equal(storybookBroken(6, 10), true);
});

test('the CLI counts and names each failing row once: error, then new, then changed', () => {
  const rows = [
    { id: 'a', pass: false, reasons: ['ssim 0.9 < min 0.99'] },
    { id: 'b', pass: false, new: true, reasons: ['new: no baseline yet'] },
    { id: 'c', pass: false, new: true, error: 'render failed' },
    { id: 'd', pass: false, error: 'render failed' },
  ];
  assert.equal(failedText(rows), '1 changed · 1 new · 2 errors');
  assert.equal(failedText(rows.slice(0, 1)), '1 changed');
  assert.equal(failedText(rows.slice(2, 3)), '0 changed · 1 error');
  assert.equal(failedText([]), '0 changed');
  assert.deepEqual(rows.map(failKind), ['CHANGED', 'NEW', 'ERROR', 'ERROR']);
  assert.equal(failedLine(rows[0]), `  CHANGED ${'a'.padEnd(60)} ssim 0.9 < min 0.99`);
  assert.equal(failedLine(rows[1]), `  NEW     ${'b'.padEnd(60)} new: no baseline yet`);
  assert.equal(failedLine(rows[3]), `  ERROR   ${'d'.padEnd(60)} render failed`);
});

test('an approved row that is not re-checked yet is neither counted nor listed as failing', () => {
  const approved = { at: '2026-12-07T00:00:00.000Z', batch: 'b1' };
  const rows = [
    { id: 'a', pass: false, reasons: ['ssim 0.9 < min 0.99'] },
    { id: 'b', pass: false, reasons: ['ssim 0.9 < min 0.99'], approved },
    { id: 'c', pass: false, new: true, approved },
    { id: 'd', pass: true },
  ];
  assert.deepEqual(
    failingRows(rows).map((r) => r.id),
    ['a']
  );
  assert.equal(failedText(failingRows(rows)), '1 changed');
  assert.equal(failingRows(new Map(rows.map((r) => [r.id, r])).values()).length, 1);
});

test("withGate: the project's gate, detail: false only when the project writes no detail channel", () => {
  const gate = { threshold: 40 };
  assert.deepEqual(withGate({ gate, detail: false }, { grid: 64 }), {
    grid: 64,
    gate,
    detail: false,
  });
  assert.deepEqual(withGate({ gate, detail: true }, { grid: 64, detail: false }), {
    grid: 64,
    gate,
  });
  assert.deepEqual(withGate({ gate }), { gate });
});

test("a row records the sha256 of the render it is about; a failed render's, none", (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pxsig-rows-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const png = join(dir, `${entry.id}.png`);
  writeFileSync(png, 'pixels');
  const ok = { ...stale, pass: true, reasons: [] };
  assert.equal(
    buildRow(entry, ok, { id: entry.id, png, ms: 1 }, null, manifest).renderSha256,
    createHash('sha256').update('pixels').digest('hex')
  );
  const failed = buildRow(entry, ok, { id: entry.id, png, error: 'timeout' }, null, manifest);
  assert.equal(failed.renderSha256, undefined);
  rmSync(png);
  assert.equal(
    buildRow(entry, ok, { id: entry.id, png, ms: 1 }, null, manifest).renderSha256,
    undefined,
    'no file: no hash'
  );
});
