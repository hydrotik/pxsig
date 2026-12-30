/**
 * The inspector's runtime counts (src/inspector/runtime-counts.ts) follow the rows pxsig's check
 * and the engine are tested on (packages/pxsig/test/fixtures/runtime-counts.json), so the Runtime
 * section counts as check.json, summary.md and junit.xml do. In process.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runtimeCounts } from '../src/inspector/runtime-counts.ts';

test('runtime counts: the shared fixture', () => {
  const { cases } = JSON.parse(
    readFileSync(new URL('../../pxsig/test/fixtures/runtime-counts.json', import.meta.url), 'utf8')
  );
  assert.ok(cases.length >= 6);
  for (const c of cases) {
    const { errors, warnings } = runtimeCounts(c.row);
    assert.deepEqual([errors, warnings], c.counts, c.why);
  }
});
