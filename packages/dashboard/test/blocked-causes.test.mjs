/**
 * The causes masks block an entry with (src/inspector/blocked-causes.ts), as the dashboard reads
 * them from the data pxsig sends (report.mjs `buildData`): a row's `masksBlocked.causes`, which
 * pxsig fills in from the reasons for a row from an engine that writes none.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildData } from '../../pxsig/src/report.mjs';
import { openProject } from '../../pxsig/src/lib/workspace.mjs';
import { causesOf } from '../src/inspector/blocked-causes.ts';

const causes = [
  { code: 'container', reason: 'mask on a container: div[data-volatile]: element children div' },
  { code: 'coverage', reason: 'masks cover 62% of the capture, over 50%' },
  { code: 'root', reason: 'a mask covers the story root: #storybook-root > *' },
];
const reasons = ['changed cells 12%', ...causes.map((c) => c.reason)];

/**
 * The rows of the data pxsig sends for a check.json holding `rows`.
 * @param {import('node:test').TestContext} t
 * @param {Record<string, unknown>[]} rows
 */
function sent(t, rows) {
  const root = mkdtempSync(join(tmpdir(), 'pxsig-causes-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.git'));
  writeFileSync(join(root, 'pxsig.config.json'), JSON.stringify({ version: 1, name: 'ui' }));
  const P = openProject({ cwd: root });
  mkdirSync(P.store.reports, { recursive: true });
  writeFileSync(
    join(P.store.reports, 'check.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), project: 'ui', rows })
  );
  // No engine binary: buildData's `versions.engine` is then null, and nothing is spawned.
  const data = buildData({ ...P, rustBin: join(root, 'no-engine') });
  return /** @type {{ rows: Record<string, unknown>[] }} */ (data.check).rows;
}

test("a row's causes: the engine's, or from its reasons when it has none; none when no mask blocks it", (t) => {
  const blocked = { coverage: 0.62, root: ['#storybook-root > *'] };
  const [withThem, without, none] = sent(t, [
    { id: 'a', pass: false, reasons, masksBlocked: { ...blocked, causes } },
    { id: 'b', pass: false, reasons, masksBlocked: blocked },
    { id: 'c', pass: false, reasons },
  ]);
  assert.deepEqual(causesOf(withThem), causes);
  assert.deepEqual(causesOf(without), causes);
  assert.deepEqual(causesOf(none), []);
});
