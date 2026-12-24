/**
 * Drift, as pxsig's lib/drift.mjs `drifts` decides it (data.ts re-exports it). The two are held
 * together by test/node-parity.test.mjs, which runs both on the same rows.
 */
import type { Row } from './types.ts';

/**
 * Passes while its render differs from the baseline, so it keeps its old baseline: the engine's
 * `differs`, else, on a row from before 0.7.7, SSIM below 1. A skipped, flaky or failed row never
 * drifts.
 */
export function drifts(r: Row): boolean {
  if (r.skipped || r.error || r.flaky || r.pass !== true) return false;
  if (typeof r.differs === 'boolean') return r.differs;
  return typeof r.metrics?.ssim === 'number' && r.metrics.ssim < 1;
}
