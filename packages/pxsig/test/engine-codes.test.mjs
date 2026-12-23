// test-layer: process — the codes are what the engine writes; the Node readers classify its rows by them
/**
 * engine-codes.test.mjs — the codes the engine writes on a check row, read by the Node side: a row
 * with no baseline (`code`), and each cause masks block an entry with (`masksBlocked.causes`). The
 * rows come from the engine itself, so a code renamed on one side fails here.
 *
 *   node --test packages/pxsig/test/engine-codes.test.mjs
 *
 * Needs the Rust binary.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { hasRust, png, rustBin, tempDir } from './fixture.mjs';
import { noBaseline } from '../src/lib/rows.mjs';
import {
  blockedCauses,
  blockedCodes,
  blockedFixes,
  blockedReasons,
  fixFor,
} from '../src/lib/mask-words.mjs';

/** @import { EngineResult } from '../src/types.js' */

test(
  "the engine's row codes are the ones the Node readers classify by",
  { skip: !hasRust && 'Rust binary not built' },
  (t) => {
    const d = tempDir('engine-codes', t);
    mkdirSync(join(d, 'png'));
    mkdirSync(join(d, 's'));
    const render = join(d, 'png', 'blocked.png');
    writeFileSync(
      render,
      png(32, 32, () => [200, 210, 220])
    );
    const cap = spawnSync(rustBin, ['capture', render, '--out', join(d, 's', 'blocked.psig')], {
      encoding: 'utf8',
    });
    assert.equal(cap.status, 0, cap.stderr);
    // Every cause at once: a mask on the story root over the whole capture (the share and the
    // root), and each problem the capture reports.
    writeFileSync(
      join(d, 'png', 'blocked.masks.json'),
      JSON.stringify({
        v: 1,
        masks: [
          {
            selector: '#storybook-root > *',
            source: 'story',
            count: 1,
            root: true,
            rects: [[0, 0, 32, 32]],
          },
        ],
        problems: [
          { kind: 'overflow', element: 'span.t: 3 px outside, up to 1 px past its box' },
          { kind: 'container', element: 'div.card' },
          { kind: 'reason', element: 'span.id' },
          { kind: 'unmeasured', element: '.late: 3 matched, 2 measured' },
        ],
      })
    );
    writeFileSync(
      join(d, 'manifest.json'),
      JSON.stringify({
        stories: [
          { id: 'blocked', sig: 's/blocked.psig' },
          { id: 'new', sig: 's/new.psig' },
        ],
      })
    );
    const r = spawnSync(
      rustBin,
      [
        'check',
        '--manifest',
        join(d, 'manifest.json'),
        '--png-dir',
        join(d, 'png'),
        '--root',
        d,
        '--artifacts',
        'none',
        '--json',
      ],
      { encoding: 'utf8' }
    );
    assert.equal(r.status, 1, r.stderr);
    /** @type {Record<string, EngineResult>} */
    const rows = Object.fromEntries(
      JSON.parse(r.stdout).results.map((/** @type {EngineResult & { id: string }} */ x) => [
        x.id,
        x,
      ])
    );

    assert.equal(noBaseline(rows.new), true, JSON.stringify(rows.new));
    assert.equal(noBaseline(rows.blocked), false);
    // A row from an engine without the codes is read by the engine's words, which these are.
    const { code, ...uncoded } = rows.new;
    assert.equal(noBaseline(uncoded), true, `${code}: ${JSON.stringify(uncoded)}`);

    const blocked = rows.blocked;
    assert.equal(blocked.pass, false);
    // Every code the engine wrote is one the readers know, and every one they know was written.
    const written = (blocked.masksBlocked?.causes ?? []).map((c) => c.code);
    assert.deepEqual([...written].sort(), [...blockedCodes].sort(), JSON.stringify(blocked));
    assert.deepEqual(
      blockedFixes(blocked),
      blockedCodes.map((c) => fixFor(c))
    );
    // The reasons the readers show are the row's, as the engine worded them.
    const reasons = blockedReasons(blocked);
    assert.equal(reasons.length, blockedCodes.length);
    for (const reason of reasons) assert.ok(blocked.reasons?.includes(reason), reason);
    // Without `causes`, the same causes come from the row's reasons.
    const { causes, ...uncaused } = blocked.masksBlocked ?? {};
    assert.deepEqual(blockedCauses({ ...blocked, masksBlocked: uncaused }), causes);
  }
);
