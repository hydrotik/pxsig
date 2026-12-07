/**
 * The gate Help › Gate describes: the report's `manifest.gate` (the project's gate, built-in
 * defaults merged in), each value missing from it taken from the built-in defaults. No imports, so
 * the tests import this file as it is.
 */

/** pxsig's built-in gate (lib/workspace/layers.mjs `DEFAULTS.gate`; a test holds them equal). */
export const GATE_DEFAULTS = {
  threshold: 24,
  minCells: 3,
  minSsim: 0.99,
  maxChangedPct: 2,
  detail: { blockDelta: 32, energyDelta: 48, minTiles: 3 },
  color: { deltaE: 3, minArea: 64, cellDeltaE: 5, minCells: 3 },
} as const;

type Detail = { blockDelta: number; energyDelta: number; minTiles: number };
type Color = { deltaE: number; minArea: number; cellDeltaE: number; minCells: number };

export interface EffectiveGate {
  /**
   * `false`: the project writes no detail channel into new baselines (the manifest's `detail`).
   * Baselines that already carry one are still checked by the detail rule. A story's
   * `parameters.pxsig.detail: false` turns it off for that story only; a story cannot turn it back
   * on. Help describes the project's value.
   */
  detailCaptured: boolean;
  threshold: number;
  minSsim: number;
  maxChangedPct: number;
  /** `0`: the cell-count rule is off. */
  minCells: number;
  /** `null`: no edge-map rule (the default). */
  maxEdgePct: number | null;
  /** `null`: the detail rule is off. */
  detail: Detail | null;
  /** `null`: the color rule is off. */
  color: Color | null;
}

const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

/**
 * A sub-rule (`detail`, `color`): `false` is off, an object overrides the defaults. `null` or absent
 * is the defaults, as the engine reads it (crates/pxsig-cli/src/gate.rs).
 */
function sub<T extends Record<string, number>>(v: unknown, defaults: T): T | null {
  if (v === false) return null;
  const set = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const out = { ...defaults };
  for (const k of Object.keys(defaults) as (keyof T & string)[])
    (out as Record<string, number>)[k] = num(set[k], defaults[k]);
  return out;
}

/** The effective gate from a report's `manifest.gate` (absent, partial or complete). */
export function effectiveGate(
  g: Record<string, unknown> | null | undefined,
  detailCaptured: unknown = true
): EffectiveGate {
  const s = g ?? {};
  const edge = s.maxEdgePct;
  return {
    detailCaptured: detailCaptured !== false,
    threshold: num(s.threshold, GATE_DEFAULTS.threshold),
    minSsim: num(s.minSsim, GATE_DEFAULTS.minSsim),
    maxChangedPct: num(s.maxChangedPct, GATE_DEFAULTS.maxChangedPct),
    minCells: num(s.minCells, GATE_DEFAULTS.minCells),
    maxEdgePct: typeof edge === 'number' && Number.isFinite(edge) ? edge : null,
    detail: sub(s.detail, GATE_DEFAULTS.detail),
    color: sub(s.color, GATE_DEFAULTS.color),
  };
}

/** One clause of the whole-image rule: its copy key under `help.gate` and its values. */
export type WholeImageClause =
  | ['wholeImageSsim', { minSsim: number }]
  | ['wholeImageShare', { maxChangedPct: number; threshold: number }]
  | ['wholeImageCells', { minCells: number; threshold: number }]
  | ['wholeImageEdge', { maxEdgePct: number }];

/** The whole-image rule's clauses, in the order the engine checks them; a rule that is off is left out. */
export function wholeImageClauses(e: EffectiveGate): WholeImageClause[] {
  const out: WholeImageClause[] = [
    ['wholeImageSsim', { minSsim: e.minSsim }],
    ['wholeImageShare', { maxChangedPct: e.maxChangedPct, threshold: e.threshold }],
  ];
  if (e.maxEdgePct !== null) out.push(['wholeImageEdge', { maxEdgePct: e.maxEdgePct }]);
  if (e.minCells > 0)
    out.push(['wholeImageCells', { minCells: e.minCells, threshold: e.threshold }]);
  return out;
}

/** One clause of the color rule: its copy key under `help.gate` and its values. */
export type ColorClause =
  | ['colorArea', { minArea: number; deltaE: number }]
  | ['colorCells', { minCells: number; cellDeltaE: number }];

/** The color rule's clauses; `0` turns one off (crates/pxsig-core/src/color.rs). Empty: off. */
export function colorClauses(e: EffectiveGate): ColorClause[] {
  const c = e.color;
  if (!c) return [];
  const out: ColorClause[] = [];
  if (c.minArea > 0) out.push(['colorArea', { minArea: c.minArea, deltaE: c.deltaE }]);
  if (c.minCells > 0) out.push(['colorCells', { minCells: c.minCells, cellDeltaE: c.cellDeltaE }]);
  return out;
}

/** What Help says of the detail rule: its copy key under `help.gate` and, when on, its values. */
export type DetailClause = ['detailOff'] | ['detailNotCaptured'] | ['detailValue', Detail];

/**
 * The detail rule's clause. The gate's `detail: false` wins: the engine then checks no detail at
 * all (crates/pxsig-cli/src/gate.rs `over`), whatever baselines carry. Otherwise, a project that
 * writes no detail channel into new baselines still checks the baselines that carry one.
 */
export function detailClause(e: EffectiveGate): DetailClause {
  if (!e.detail) return ['detailOff'];
  if (!e.detailCaptured) return ['detailNotCaptured'];
  return ['detailValue', e.detail];
}
