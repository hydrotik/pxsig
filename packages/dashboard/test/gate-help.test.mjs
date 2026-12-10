/**
 * The gate Help › Gate describes (src/views/gate-help.ts): the report's gate with the built-in
 * defaults as the fallback, rules that are off left out, and a copy string with a placeholder for
 * every value it is given.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DEFAULTS } from '../../pxsig/src/lib/workspace/layers.mjs';
import {
  GATE_DEFAULTS,
  colorClauses,
  detailClause,
  effectiveGate,
  wholeImageClauses,
} from '../src/views/gate-help.ts';

const gateCopy = JSON.parse(readFileSync(new URL('../src/copy/en.json', import.meta.url), 'utf8'))
  .help.gate;

test("the fallback is pxsig's built-in gate", () => {
  assert.deepEqual(GATE_DEFAULTS, DEFAULTS.gate);
});

test('no gate in the report: the built-in defaults', () => {
  for (const g of [undefined, null, {}]) {
    const e = effectiveGate(g);
    assert.deepEqual(e, { ...DEFAULTS.gate, maxEdgePct: null, detailCaptured: true });
    assert.deepEqual(wholeImageClauses(e), [
      ['wholeImageSsim', { minSsim: 0.99 }],
      ['wholeImageShare', { maxChangedPct: 2, threshold: 24 }],
      ['wholeImageCells', { minCells: 3, threshold: 24 }],
    ]);
  }
});

test("the report's values win, key by key", () => {
  const e = effectiveGate({
    threshold: 40,
    minCells: 5,
    maxEdgePct: 1.5,
    detail: { minTiles: 6 },
    color: { deltaE: 4 },
  });
  assert.equal(e.threshold, 40);
  assert.equal(e.minSsim, 0.99);
  assert.deepEqual(e.detail, { blockDelta: 32, energyDelta: 48, minTiles: 6 });
  assert.deepEqual(e.color, { deltaE: 4, minArea: 64, cellDeltaE: 5, minCells: 3 });
  assert.deepEqual(wholeImageClauses(e), [
    ['wholeImageSsim', { minSsim: 0.99 }],
    ['wholeImageShare', { maxChangedPct: 2, threshold: 40 }],
    ['wholeImageEdge', { maxEdgePct: 1.5 }],
    ['wholeImageCells', { minCells: 5, threshold: 40 }],
  ]);
});

test('rules that are off: detail and color false, minCells 0', () => {
  const e = effectiveGate({ detail: false, color: false, minCells: 0 });
  assert.equal(e.detail, null);
  assert.equal(e.color, null);
  assert.ok(!wholeImageClauses(e).some(([k]) => k === 'wholeImageCells'));
});

test('detail or color null is the defaults, as the engine reads it', () => {
  const e = effectiveGate({ detail: null, color: null });
  assert.deepEqual(e.detail, DEFAULTS.gate.detail);
  assert.deepEqual(e.color, DEFAULTS.gate.color);
});

test('each copy string names every value it is given', () => {
  const e = effectiveGate({ maxEdgePct: 1 });
  const given = [
    ...wholeImageClauses(e),
    ['detailValue', e.detail],
    ...colorClauses(e),
    ['colorValue', { rules: '' }],
    ['lastRule', { rule: '' }],
    ['wholeImageValue', { rules: '' }],
  ];
  for (const [key, values] of given) {
    const names = [...gateCopy[key].matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    assert.deepEqual(new Set(names), new Set(Object.keys(values)), key);
  }
  assert.equal(typeof gateCopy.detailOff, 'string');
  assert.equal(typeof gateCopy.detailNotCaptured, 'string');
});

test('color clauses: 0 turns one off, both 0 or false is the rule off', () => {
  assert.deepEqual(colorClauses(effectiveGate({})), [
    ['colorArea', { minArea: 64, deltaE: 3 }],
    ['colorCells', { minCells: 3, cellDeltaE: 5 }],
  ]);
  assert.deepEqual(colorClauses(effectiveGate({ color: { minArea: 0 } })), [
    ['colorCells', { minCells: 3, cellDeltaE: 5 }],
  ]);
  assert.deepEqual(colorClauses(effectiveGate({ color: { minCells: 0 } })), [
    ['colorArea', { minArea: 64, deltaE: 3 }],
  ]);
  assert.deepEqual(colorClauses(effectiveGate({ color: { minArea: 0, minCells: 0 } })), []);
  assert.deepEqual(colorClauses(effectiveGate({ color: false })), []);
});

test("no detail channel captured (the manifest's detail false) is said apart from the rule", () => {
  assert.equal(effectiveGate({}, false).detailCaptured, false);
  assert.equal(effectiveGate({}).detailCaptured, true);
  assert.equal(effectiveGate({}, undefined).detailCaptured, true);
});

test("the detail clause: the gate's Off wins over the project's detail false", () => {
  const values = { blockDelta: 32, energyDelta: 48, minTiles: 3 };
  assert.deepEqual(detailClause(effectiveGate({})), ['detailValue', values]);
  assert.deepEqual(detailClause(effectiveGate({}, false)), ['detailNotCaptured']);
  assert.deepEqual(detailClause(effectiveGate({ detail: false })), ['detailOff']);
  assert.deepEqual(detailClause(effectiveGate({ detail: false }, false)), ['detailOff']);
});
