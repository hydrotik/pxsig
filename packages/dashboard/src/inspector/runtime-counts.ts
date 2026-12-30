/**
 * A row's runtime errors and warnings, as the check counts them (docs/spec.md, "Runtime signals";
 * packages/pxsig/src/lib/runtime.mjs `rowRuntimeCounts`, the engine's `counts` in
 * crates/pxsig-cli/src/report_runtime.rs): the messages listed and those only counted, every long
 * task and a page not read one warning each, and nothing for a skipped row, whose `runtime` is an
 * earlier check's. All three are tested on packages/pxsig/test/fixtures/runtime-counts.json. No
 * imports but types, so a test runs it in Node.
 */
import type { Row } from '../data';

export function runtimeCounts(row: Pick<Row, 'skipped' | 'runtime'>) {
  const rt = row.skipped ? undefined : row.runtime;
  if (!rt) return { errors: 0, warnings: 0 };
  return {
    errors: rt.errors.length + (rt.more?.errors ?? 0),
    warnings:
      rt.warnings.length +
      (rt.more?.warnings ?? 0) +
      (rt.longTasks?.count ?? 0) +
      (rt.unread ? 1 : 0),
  };
}
