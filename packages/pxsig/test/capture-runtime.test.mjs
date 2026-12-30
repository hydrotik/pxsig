// A page's runtime as the capture reads it: the page hook (lib/capture/runtime.mjs) on a stub
// `window`, the windows read before a reload and at a story switch, and a render worker's context
// (lib/capture/render.mjs) on a stub browser. In process.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { KEEP, readOf, tailOf, UNREADABLE } from '../src/lib/runtime.mjs';
import { renderStories, switchStory } from '../src/lib/capture/render.mjs';
import { HOOK_OPTIONS, readRuntime, runtimeHook } from '../src/lib/capture/runtime.mjs';
import { read } from './runtime-helpers.mjs';
/** @import { RuntimeRead } from '../src/types.js' */

/**
 * Run a page-side function as Playwright would, against a stub `window`.
 * @param {Record<string, unknown>} win
 */
const pageOn = (win) =>
  /** @type {import('playwright').Page} */ (
    /** @type {unknown} */ ({
      evaluate: async (/** @type {(a: unknown) => unknown} */ fn, /** @type {unknown} */ arg) => {
        const g = /** @type {Record<string, unknown>} */ (globalThis);
        g.window = win;
        try {
          return await fn(arg);
        } finally {
          delete g.window;
        }
      },
    })
  );
/** A hook whose `take` gives `v`, or throws when `v` is an Error. */
const hookGiving = (/** @type {unknown} */ v) => ({
  take() {
    if (v instanceof Error) throw v;
    return v;
  },
});
const rejecting = /** @type {import('playwright').Page} */ (
  /** @type {unknown} */ ({
    evaluate: async () => {
      throw new Error('Target page, context or browser has been closed');
    },
  })
);

test('a window read before a reload: every way it fails is UNREADABLE, as a malformed one', async (t) => {
  const ok = read({ errors: [{ source: 'console', parts: ['x'] }], errorCount: 1 });
  assert.deepEqual(await readRuntime(pageOn({ __pxsigRuntime: hookGiving(ok) })), ok);
  const failing = {
    'a rejected evaluate': rejecting,
    'no hook': pageOn({}),
    'a hook set to null': pageOn({ __pxsigRuntime: null }),
    'a hook replaced with {}': pageOn({ __pxsigRuntime: {} }),
    'a take that throws': pageOn({ __pxsigRuntime: hookGiving(new Error('take')) }),
    'a take that gives nothing': pageOn({ __pxsigRuntime: hookGiving(undefined) }),
    'a malformed window': pageOn({ __pxsigRuntime: hookGiving({ errors: 'x', warnings: [] }) }),
  };
  for (const [how, page] of Object.entries(failing))
    assert.equal(await readRuntime(page), UNREADABLE, how);
  // A read that takes over 2 s.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const hung = readRuntime(
    /** @type {import('playwright').Page} */ (
      /** @type {unknown} */ ({ evaluate: () => new Promise(() => {}) })
    )
  );
  const settled = () =>
    Promise.race([hung, new Promise((ok) => setImmediate(() => ok('pending')))]);
  t.mock.timers.tick(1999);
  assert.equal(await settled(), 'pending');
  t.mock.timers.tick(1);
  assert.equal(await settled(), UNREADABLE);
});

test("a story switch's windows: every way one fails is UNREADABLE, so the last story is unread on a fresh page", async () => {
  const ok = read({ warnings: [{ source: 'console', parts: ['teardown'] }], warningCount: 1 });
  /** A loaded preview that renders whatever it is asked to, emitting `storyChanged` first. */
  const preview = (/** @type {Record<string, unknown>} */ extra) => {
    /** @type {Record<string, Function[]>} */
    const on = {};
    const pv = {
      currentRender: { id: 'a--old' },
      channel: {
        on: (/** @type {string} */ n, /** @type {Function} */ f) => (on[n] ??= []).push(f),
        off: (/** @type {string} */ n, /** @type {Function} */ f) => {
          on[n] = (on[n] ?? []).filter((x) => x !== f);
        },
        emit: (/** @type {string} */ _n, /** @type {{ storyId: string }} */ { storyId }) => {
          for (const f of on.storyChanged ?? []) f();
          pv.currentRender = { id: storyId };
          for (const f of on.storyRendered ?? []) f();
        },
      },
    };
    return pageOn({ __STORYBOOK_PREVIEW__: pv, ...extra });
  };
  // Read: one window as the switch starts, one once the last story is torn down.
  const good = await switchStory(preview({ __pxsigRuntime: hookGiving(ok) }), 'a--new');
  assert.deepEqual(good, { rendered: true, tail: [ok, ok] });
  assert.equal(tailOf(good.tail).fresh, false);
  const failing = {
    'a rejected evaluate': rejecting,
    'no hook': preview({}),
    'a hook set to null': preview({ __pxsigRuntime: null }),
    'a hook replaced with {}': preview({ __pxsigRuntime: {} }),
    'a take that throws': preview({ __pxsigRuntime: hookGiving(new Error('take')) }),
    'a take that gives nothing': preview({ __pxsigRuntime: hookGiving(undefined) }),
  };
  for (const [how, page] of Object.entries(failing)) {
    const sw = await switchStory(page, 'a--new');
    assert.ok(sw.tail.length > 0 && sw.tail.every((w) => w === UNREADABLE), how);
    assert.deepEqual(
      tailOf(sw.tail),
      { runtime: { errors: [], warnings: [], unread: true }, fresh: true },
      how
    );
  }
});

/**
 * A browser whose context and page answer just enough of renderStories: every navigation fails
 * (an entry's own error), and `closed` counts the contexts closed.
 */
function stubBrowser() {
  const page = {
    on() {},
    viewportSize: () => ({ width: 900, height: 600 }),
    goto: async () => {
      throw new Error('no Storybook here');
    },
    evaluate: async () => null,
    close: async () => {},
  };
  const b = {
    opened: 0,
    closed: 0,
    newContext: async () => {
      b.opened++;
      return {
        addInitScript: async () => {},
        newPage: async () => page,
        close: async () => {
          b.closed++;
        },
      };
    },
  };
  return b;
}

test("a render worker closes its context however its loop ends, a throw outside an entry's handler too", async (t) => {
  const out = mkdtempSync(join(tmpdir(), 'pxsig-runtime-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const stories = [{ id: 'a--b' }, { id: 'a--c' }];
  const done = stubBrowser();
  const r = await renderStories(/** @type {never} */ (done), stories, out);
  assert.deepEqual(
    r.results.map((x) => x.error),
    ['no Storybook here', 'no Storybook here']
  );
  // The stub page's reads give nothing: a render that threw carries `unread` beside its error.
  assert.deepEqual(
    r.results.map((x) => x.runtime),
    [0, 1].map(() => ({ errors: [], warnings: [], unread: true }))
  );
  // A failed navigation starts the next entry on a fresh context: two opened, both closed.
  assert.deepEqual([done.opened, done.closed], [2, 2]);
  const thrown = stubBrowser();
  await assert.rejects(
    renderStories(/** @type {never} */ (thrown), stories, out, {
      onEntry: () => {
        throw new Error('onEntry');
      },
    }),
    /onEntry/
  );
  assert.deepEqual([thrown.opened, thrown.closed], [1, 1]);
});

/**
 * Run `fn` on the page hook as the page has it (`runtimeHook` with `HOOK_OPTIONS`), on a stub
 * `window` here, with the console the hook wraps silenced; answers the hook's read.
 * @param {() => void} fn
 * @returns {RuntimeRead}
 */
function runHook(fn) {
  const g = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));
  const { error, warn } = console;
  console.error = console.warn = () => {};
  g.window = { addEventListener() {} };
  try {
    runtimeHook(HOOK_OPTIONS);
    fn();
    return /** @type {NonNullable<Window['__pxsigRuntime']>} */ (window.__pxsigRuntime).take();
  } finally {
    console.error = error;
    console.warn = warn;
    delete g.window;
  }
}

/**
 * Each call's arguments through the hook's `console.error`: the errors' messages and the
 * warnings' sources.
 * @param {unknown[][]} calls
 */
const logged = (calls) => {
  const read = runHook(() => {
    for (const args of calls) console.error(...args);
  });
  return {
    errors: read.errors.map((m) => m.parts[0]),
    warnings: read.warnings.map((m) => m.source),
  };
};

test("React development warnings, as React 18 and 19 log them, are the page hook's warnings", () => {
  const react = [
    // React 19: the format string, as React passes it to console.error
    'Each child in a list should have a unique "key" prop.%s%s See https://react.dev/link/warning-keys for more information.',
    'Encountered two children with the same key, `%s`. Keys should be unique',
    '%s: `key` is not a prop. Trying to access it will result in `undefined` being returned.',
    'An update to %s inside a test was not wrapped in act(...).\n\nWhen testing, code that causes',
    'Invalid DOM property `%s`. Did you mean `%s`?',
    'React does not recognize the `%s` prop on a DOM element. If you intentionally want it',
    'Invalid value for prop %s on <%s> tag. Either remove it from the element',
    'Received NaN for the `%s` attribute. If this is expected, cast the value to a string.',
    'Received the string `%s` for the boolean attribute `%s`. %s Did you mean %s={%s}?',
    'In HTML, %s cannot be a child of <%s>.%s\nThis will cause a hydration error.%s',
    'A component is changing an uncontrolled input to be controlled. This is likely caused',
    'You provided a `value` prop to a form field without an `onChange` handler.',
    'Cannot update a component (`%s`) while rendering a different component (`%s`).',
    'Using UNSAFE_componentWillMount in strict mode is not recommended and may indicate bugs',
    'Accessing element.ref was removed in React 19. ref is now a regular prop.',
    'A props object containing a "key" prop is being spread into JSX:\n  let props = %s;\n  <%s {...props} />',
    'Unsupported vendor-prefixed style property %s. Did you mean %s?',
    // React 18: `Warning: ` before the format
    'Warning: Each child in a list should have a unique "key" prop.%s%s See https://reactjs.org/link/warning-keys for more information.%s',
    'Warning: An update to %s inside a test was not wrapped in act(...).',
    'Warning: Received `%s` for a non-boolean attribute `%s`.',
    'Warning: validateDOMNesting(...): %s cannot appear as a child of <%s>.%s',
    'Warning: %s: Support for defaultProps will be removed from function components in a future major release. Use JavaScript default parameters instead.',
    'Warning: A props object containing a "key" prop is being spread into JSX:\n  let props = %s;',
    'Warning: Unsupported style property %s. Did you mean %s?',
    'Warning: Function components cannot be given refs. Attempts to access this ref will fail.',
    'Warning: Failed %s type: %s%s',
    // A message already formatted, a value in place of %s
    'An update to Card inside a test was not wrapped in act(...).',
  ];
  // One window per message: a window keeps KEEP of each kind.
  for (const m of react) assert.deepEqual(logged([[m]]), { errors: [], warnings: ['react'] }, m);
  const errors = [
    // An app's own errors, `Warning` mid-text, another library's `Warning: `, and React messages
    // not on the list (Maximum update depth exceeded stays an error on purpose), or that React
    // logs with console.warn (a renamed lifecycle)
    'Error: boom',
    'TypeError: Cannot read properties of undefined',
    'Request failed. Warning: Each child in a list should have a unique "key" prop.',
    'Warning: %s failed',
    'Warning: the cache is stale',
    'Maximum update depth exceeded. This can happen when a component calls setState',
    'Invalid hook call. Hooks can only be called inside of the body of a function component.',
    'Warning: componentWillReceiveProps has been renamed, and is not recommended for use',
    'Each child must be a string',
    '',
  ];
  for (const first of [
    ...errors,
    new Error('Each child in a list should have a unique "key" prop.'),
    undefined,
  ])
    assert.deepEqual(logged([[first]]).warnings.length, 0, String(first));
  // ...and each is an error.
  assert.equal(logged(errors.slice(0, KEEP).map((m) => [m])).errors.length, KEEP);
});

test('the page hook keeps what a row keeps: KEEP messages per kind, the rest counted', () => {
  const read = runHook(() => {
    for (let i = 0; i < KEEP + 5; i++) console.error(`e${i}`);
    console.warn('w', 'x'.repeat(5000), ...Array.from({ length: 20 }, () => 'p'));
  });
  assert.equal(read.errors.length, KEEP);
  assert.equal(read.errorCount, KEEP + 5);
  assert.equal(read.warnings[0].parts.length, 8);
  assert.equal(read.warnings[0].parts[1].length, 1000);
  assert.deepEqual(readOf(read), read, "the hook's read is one readOf takes as it is");
});
