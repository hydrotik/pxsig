// test-layer: process — the server's decision route and its integrity pass, on the fixture's store.
/**
 * server-decision-ledger.test.mjs — a decision refreshes the integrity ledger (serve/review.mjs,
 * `scheduleIntegrity(srv, S, 'decision')`): a decision that writes no baseline is seen by no file
 * watch, so before, the dashboard's Unreviewed count stayed where it was after Mark reviewed until
 * the next check.
 *
 *   node --test packages/pxsig/test/server-decision-ledger.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { paths, sha256File } from '../src/lib/approvals.mjs';
import { findWorkspace } from '../src/lib/workspace.mjs';
import { createPxsigServer } from '../src/serve/create.mjs';
import { review } from '../src/serve/review.mjs';
import { fixture, hasRust } from './fixture.mjs';

test(
  'Mark reviewed and its undo move the ledger’s unreviewed count',
  { skip: hasRust ? false : 'Rust binary not built' },
  async (t) => {
    const f = fixture({ t });
    const app = createPxsigServer({
      ws: findWorkspace({ cwd: f.repo }),
      flags: {},
      port: 0,
      open: false,
    });
    try {
      await app.start();
      const { srv } = app;
      const S = [...srv.states.values()][0];
      await S.integrityDone;
      const count = () => S.integrity?.summary?.unreviewed?.count ?? 0;
      /** The count once the debounced pass after a decision has run, or the last one seen. */
      const settle = async (/** @type {number} */ want) => {
        for (let i = 0; i < 40 && count() !== want; i++) await sleep(250);
        await S.integrityDone;
        return count();
      };
      const before = count();
      assert.ok(before > 0, 'the fixture has unreviewed baselines');
      const id = f.ids.ok;
      const e = /** @type {import('../src/types.js').ManifestEntry} */ (
        S.manifest.stories.find((x) => x.id === id)
      );
      const hash = /** @type {string} */ (sha256File(paths(S.P, e).sig));
      // The last check compared these bytes (the engine's `baselineSha256`; the fixture's rows
      // predate it): Mark reviewed needs it.
      const report = JSON.parse(readFileSync(S.checkPath, 'utf8'));
      report.rows.find((/** @type {{ id: string }} */ r) => r.id === id).baselineSha256 = hash;
      writeFileSync(S.checkPath, JSON.stringify(report));
      await review(srv, S, 'mark-reviewed', id, { via: 'dashboard', sha256: hash });
      assert.equal(await settle(before - 1), before - 1, 'one fewer after Mark reviewed');
      await review(srv, S, 'unreview', id, { via: 'dashboard' });
      assert.equal(await settle(before), before, 'back after its undo');
    } finally {
      await app.stop();
    }
  }
);
