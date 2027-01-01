/**
 * engine-json.test.mjs — the JSON pxsig writes for the engine to read (lib/files.mjs `jsonText`):
 * a lone surrogate from the page is written as U+FFFD, not as a `\ud83d` escape the engine's
 * reader refuses; a mask's element name is cut without splitting a surrogate pair; and each module
 * that writes JSON for the engine writes it through `jsonText`.
 *
 *   node --test packages/pxsig/test/engine-json.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { writeBoxes } from '../src/lib/capture/boxes.mjs';
import { measureMasks } from '../src/lib/capture/mask-measure.mjs';
import { masksFile, writeMasks } from '../src/lib/capture/masks.mjs';
import { appendLine, jsonText } from '../src/lib/files.mjs';
import { tempDir } from './fixture.mjs';

/** A `\ud800`-`\udfff` escape: what the engine's JSON reader refuses when it is unpaired. */
const SURROGATE_ESCAPE = /\\u[dD][89a-fA-F]/;
const LONE = 'Name \ud83d…';

test('jsonText writes a lone surrogate as U+FFFD and keeps a pair whole', () => {
  for (const pretty of [false, true]) {
    const text = jsonText({ a: [LONE, '\ude00 x'], b: { c: 'pair 😀' } }, pretty);
    assert.doesNotMatch(text, SURROGATE_ESCAPE);
    assert.deepEqual(JSON.parse(text), {
      a: ['Name \ufffd…', '\ufffd x'],
      b: { c: 'pair 😀' },
    });
  }
});

test('the text and masks records and a log line hold no surrogate escape', async (t) => {
  const dir = tempDir('engine-json', t);
  const boxes = join(dir, 'a.boxes.json');
  const rec = { runs: [{ path: '0/#0', s: LONE, st: 0, boxes: [] }], elements: [], styles: [] };
  const page = /** @type {import('playwright').Page} */ (
    /** @type {unknown} */ ({ evaluate: async () => rec })
  );
  const got = await writeBoxes(page, boxes);
  assert.ok(!('error' in got), JSON.stringify(got));
  const text = readFileSync(boxes, 'utf8');
  assert.doesNotMatch(text, SURROGATE_ESCAPE);
  assert.equal(JSON.parse(text).runs[0].s, 'Name \ufffd…');

  const png = join(dir, 'a.png');
  writeMasks(png, {
    applied: [
      {
        selector: '[data-volatile="t"]',
        source: 'attribute',
        reason: LONE,
        count: 1,
        px: 4,
        rects: [],
      },
    ],
    problems: [{ kind: 'reason', element: `span#${LONE}` }],
  });
  assert.doesNotMatch(readFileSync(masksFile(png), 'utf8'), SURROGATE_ESCAPE);

  const log = join(dir, 'approvals.ndjson');
  appendLine(log, { id: 'a--b', reason: LONE });
  assert.doesNotMatch(readFileSync(log, 'utf8'), SURROGATE_ESCAPE);
});

test("a mask's element name is cut at 120 code units without splitting a pair", async (t) => {
  /** @param {string} id */
  const element = (id) => ({
    id,
    localName: 'span',
    classList: [],
    children: [],
    shadowRoot: null,
    getAttribute: () => '',
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 10, bottom: 10 }),
  });
  // 'span#' and 114 x's: the emoji's high half is unit 119, the last one the name may hold.
  const across = element(`${'x'.repeat(114)}😀tail`);
  const before = element(`${'x'.repeat(113)}😀tail`);
  const g = /** @type {{ document?: unknown }} */ (globalThis);
  g.document = { querySelector: () => null };
  t.after(() => delete g.document);
  const page = /** @type {import('playwright').Page} */ (
    /** @type {unknown} */ ({
      viewportSize: () => ({ width: 100, height: 100 }),
      locator: (/** @type {string} */ sel) => ({
        evaluateAll: async (/** @type {Function} */ fn, /** @type {unknown} */ arg) =>
          fn(sel === '[data-volatile]' ? [across, before] : [], arg),
      }),
    })
  );
  const { problems } = await measureMasks(
    page,
    [{ selector: '[data-volatile]', source: 'attribute' }],
    null
  );
  assert.deepEqual(
    problems.map((p) => p.element),
    [`span#${'x'.repeat(114)}`, `span#${'x'.repeat(113)}😀`]
  );
});

/**
 * Each module that writes a file, a request or an argument the engine parses as JSON, with the
 * `JSON.stringify` calls it makes for anything else (boxes.mjs: a style's lookup key).
 */
const ENGINE_BOUND = {
  'lib/capture/boxes.mjs': 1,
  'lib/capture/masks.mjs': 0,
  'lib/capture/fonts.mjs': 0,
  'lib/workspace/run-manifest.mjs': 0,
  'lib/setup/migrate.mjs': 1,
  'lib/setup/migrate-pairs.mjs': 0,
  'lib/pairs-cache.mjs': 1,
  'lib/react/index.mjs': 0,
  'lib/react/backend.mjs': 0,
  'lib/repair/restore.mjs': 0,
  'lib/approvals/record-repair.mjs': 0,
  'lib/integrity/context.mjs': 0,
  'check/render.mjs': 0,
  'check/compare.mjs': 0,
  'check/write-baselines.mjs': 0,
  'serve/engine.mjs': 0,
};

test('each module that writes JSON for the engine writes it through jsonText', () => {
  const src = join(import.meta.dirname, '..', 'src');
  for (const [file, others] of Object.entries(ENGINE_BOUND)) {
    const text = readFileSync(join(src, file), 'utf8');
    assert.match(text, /\bjsonText\(/, `${file} uses jsonText`);
    assert.equal(text.split('JSON.stringify(').length - 1, others, `${file}: JSON.stringify calls`);
  }
});
