/**
 * test-flags.mjs — for the tests of a script's command line (lib/flags.mjs): run a parse in
 * process and catch the usage error it ends in.
 */
import assert from 'node:assert/strict';

/**
 * Runs `parse`, which must exit 2; returns what it printed on stderr.
 * @param {import('node:test').TestContext} t
 * @param {() => unknown} parse
 */
export function usageError(t, parse) {
  const exit = t.mock.method(process, 'exit', (/** @type {number} */ code) => {
    throw new Error(`exit ${code}`);
  });
  const error = t.mock.method(console, 'error', () => {});
  try {
    assert.throws(parse, /^Error: exit 2$/);
    assert.equal(exit.mock.callCount(), 1);
    return error.mock.calls.map((c) => String(c.arguments[0])).join('\n');
  } finally {
    exit.mock.restore();
    error.mock.restore();
  }
}
