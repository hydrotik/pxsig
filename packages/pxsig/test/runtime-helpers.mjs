// What runtime.test.mjs and capture-runtime.test.mjs share: a page's read with defaults.
/** @import { RuntimeRead } from '../src/types.js' */

/** @param {Partial<RuntimeRead>} r @returns {RuntimeRead} */
export const read = (r) => ({
  errors: [],
  warnings: [],
  errorCount: r.errors?.length ?? 0,
  warningCount: r.warnings?.length ?? 0,
  longTasks: 0,
  longestMs: 0,
  ...r,
});
