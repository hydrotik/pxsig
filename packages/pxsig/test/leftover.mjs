/**
 * leftover.mjs — after an in-process server stops, no child process of this test process may
 * remain. One left (an engine started after stop(), say) keeps the test file's process running
 * until the runner's 300 s timeout, and on Windows keeps its working folder busy; this says so
 * within seconds, naming the test that left it.
 */
import assert from 'node:assert/strict';

/** How many child processes this process holds now (node's `ProcessWrap` handles). */
export const children = () =>
  process.getActiveResourcesInfo().filter((r) => r === 'ProcessWrap').length;

/**
 * Waits up to `ms` for every child process to have exited, then asserts none is left.
 * @param {string} what what stopped, for the message
 * @param {number} [ms]
 */
export async function noChildLeft(what, ms = 5000) {
  for (const until = Date.now() + ms; children() && Date.now() < until;)
    await new Promise((r) => setTimeout(r, 50));
  assert.equal(children(), 0, `${what}: a child process outlived it`);
}
