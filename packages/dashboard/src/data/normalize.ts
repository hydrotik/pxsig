/** The report data as the views read it (data.ts re-exports normalizeData). */
import type { CheckReport, Data } from './types.ts';

/** Counts a report's summary carries; a report missing one (written by an older or partial run) reads it as 0. */
const SUMMARY_COUNTS = [
  'entries',
  'checked',
  'skipped',
  'passed',
  'failed',
  'flaky',
  'errors',
  'cached',
  'a11yViolations',
  'a11yNew',
  'concurrency',
] as const;

/**
 * The report as the views read it: a summary with every count and its modes, and a rows list, even
 * when the file has less (a sparse or hand-written check.json). Timings stay as they are: `fmt.ms`
 * shows a dash for a missing one.
 */
export function normalizeData(d: Data): Data {
  if (!d?.check) return d;
  const sm = (d.check.summary ?? {}) as Partial<CheckReport['summary']>;
  const summary = { ...sm } as CheckReport['summary'];
  for (const k of SUMMARY_COUNTS) if (typeof summary[k] !== 'number') summary[k] = 0;
  if (!Array.isArray(summary.modes)) summary.modes = [];
  if (summary.affected === undefined) summary.affected = null;
  return {
    ...d,
    check: { ...d.check, summary, rows: Array.isArray(d.check.rows) ? d.check.rows : [] },
  };
}
