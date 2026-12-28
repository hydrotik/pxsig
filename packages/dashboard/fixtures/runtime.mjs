/// <reference types="node" />
/**
 * runtime.mjs — the runtime scenario (scenarios.mjs adds it): rows whose page said something while
 * the story rendered (`runtime`, docs/spec.md "Runtime signals"), which the inspector's Runtime
 * section lists. One entry whose pixels pass with an uncaught exception, an unhandled rejection
 * and a console.error (it fails the check: the runtime gate is on enforce), more than the list
 * keeps; one with warnings only, a console.warn and a React development warning, long tasks and
 * a page that could not be read (alerts). Fixed values, neutral names.
 */
// scenarios.mjs imports this file; its helpers are read only when a scenario is built.
import { data, entry, row } from './scenarios.mjs';

export const RUNTIME_IDS = {
  errors: 'ui-button--primary',
  warnings: 'ui-card--default',
};

export const RUNTIME_SCENARIOS = {
  runtime() {
    return data({
      rows: [
        row(RUNTIME_IDS.errors, {
          runtime: {
            errors: [
              { source: 'exception', message: 'TypeError: Cannot read properties of undefined' },
              { source: 'rejection', message: 'Error: request failed' },
              { source: 'console', message: 'Failed to load the price list' },
            ],
            warnings: [],
            more: { errors: 2, warnings: 0 },
          },
        }),
        row(RUNTIME_IDS.warnings, {
          runtime: {
            errors: [],
            warnings: [
              { source: 'console', message: 'The size prop is deprecated' },
              { source: 'react', message: 'Each child in a list should have a unique "key" prop.' },
            ],
            longTasks: { count: 2, longestMs: 140 },
            // The page's messages could not be read (one warning; lib/runtime.mjs runtimeCounts).
            unread: true,
          },
        }),
      ],
      entries: [entry(RUNTIME_IDS.errors), entry(RUNTIME_IDS.warnings)],
      summary: { runtimeGate: 'enforce' },
    });
  },
};
