// Runtime signals (lib/runtime.mjs): a story page's messages made bounded and free of local paths,
// a row's `runtime`, two of them merged, its counts and lines, the runtime gate (an error fails even
// when the pixels pass; warnings never do; `off` fails nothing) and the renders `check --update`
// refuses; and the page hook (lib/capture/runtime.mjs), on a stub `window`. In process.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  KEEP,
  mergeRuntime,
  readOf,
  rowRuntimeCounts,
  runtimeCounts,
  tailOf,
  runtimeLines,
  runtimeOf,
  runtimeRefused,
  runtimeText,
  UNREADABLE,
} from '../src/lib/runtime.mjs';
import { localRoots, MAX_CHARS, messageOf } from '../src/lib/runtime-message.mjs';
import { BIDI_CLASS } from '../src/lib/bidi.mjs';
import { renderStories, switchStory } from '../src/lib/capture/render.mjs';
import { HOOK_OPTIONS, readRuntime, runtimeHook } from '../src/lib/capture/runtime.mjs';
import { buildRow, summarize } from '../src/lib/rows.mjs';
import {
  checkCounts,
  checkEnforcementConfig,
  checkFindings,
  outcome,
  resolveEnforcement,
} from '../src/lib/enforcement.mjs';
import { proj } from './enforcement-helpers.mjs';
/** @import { CheckRow, RuntimeRead, RuntimeSignals } from '../src/types.js' */

/** @param {Partial<RuntimeRead>} r @returns {RuntimeRead} */
const read = (r) => ({
  errors: [],
  warnings: [],
  errorCount: r.errors?.length ?? 0,
  warningCount: r.warnings?.length ?? 0,
  longTasks: 0,
  longestMs: 0,
  ...r,
});

test('a message: substitutions, the first line, bounded', () => {
  assert.equal(messageOf(['Warning: %s is %d%%', 'Button', '3']), 'Warning: Button is 3%');
  assert.equal(messageOf(['%cstyled', 'color: red']), 'styled');
  assert.equal(messageOf(['a', 'b', '{"x":1}']), 'a b {"x":1}');
  assert.equal(messageOf(['Error: boom\n    at Story (x.tsx:1:2)']), 'Error: boom');
  const long = messageOf(['x'.repeat(500)]);
  assert.equal(long.length, MAX_CHARS);
  assert.ok(long.endsWith('…'));
  assert.equal(messageOf([]), '');
});

test('a message: its first line with text once escape sequences, control and bidirectional characters go; a lone \\r or U+2028 ends a line', () => {
  const none = localRoots({ home: null, workspace: null });
  const cases = [
    ['\x1b[31mred\x1b[0m boom\rfake line\x07\x00', 'red boom'],
    ['\x1b[1;31mTypeError\x1b[39;22m: x is undefined', 'TypeError: x is undefined'],
    ['\x1b]0;title\x07a \x1b]8;;https://x/y\x1b\\link\x1b]8;;\x1b\\ b', 'a link b'],
    ['\x9b2Jcleared', 'cleared'],
    ['one\u2028two', 'one'],
    ['one\u2029two', 'one'],
    ['one\x85two', 'one'],
    ['one\r\ntwo', 'one'],
    ['a\tb\vc\fd', 'a b c d'],
    ['bell\x07 del\x7f c1\x91 nul\x00 esc\x1b', 'bell del c1 nul esc'],
    // The first line is cut before escape sequences go: one never reaches into the next line.
    ['a\x1b]0;t\nsecond\x07third', 'a'],
    ['a\x1b[31\nb', 'a'],
    // A line that holds no text once cleaned is skipped: the message is the first one with text.
    ['\x1b[0m\nreal message', 'real message'],
    ['\x1b[2K\rLoading', 'Loading'],
    ['\x85text', 'text'],
    ['  \x07 \n\t\u202e\r\nlast\nnot this', 'last'],
    ['\x1b[0m\n\x07', ''],
    // A control string without its terminator ends at the line's end (the hook's 1000-character
    // cut through an OSC 8 link), or at the next ESC.
    ['see \x1b]8;;https://x/y', 'see'],
    ['see \x1b]8;;https://x/y\x1b[1mbold', 'see bold'],
    // Every ECMA-48 form: other escape sequences, and DCS, SOS, PM, APC up to ST, also as C1.
    ['a\x1b(Bb\x1b7c\x1b8d\x1b=e\x1b#8f', 'abcdef'],
    ['a\x1bPq#0;2\x1b\\b\x1bXsos\x1b\\c\x1b^pm\x1b\\d\x1b_apc\x1b\\e', 'abcde'],
    ['a\x90dcs\x9cb\x98sos\x9cc\x9epm\x9cd\x9fapc\x9ce\x9dosc\x07f', 'abcdef'],
    // Unicode's Bidi_Control characters (lib/bidi.mjs) reorder what a reader sees.
    ['a\u202eb\u202cc \u2066d\u2069 \u200ee\u200f', 'abc d e'],
    ['\u2067\u2068f\u202a\u202b\u202dg\u061c', 'fg'],
    // A page cannot write the placeholders the folders are replaced with.
    ['\x01H\x01/x.js', 'H/x.js'],
  ];
  for (const [input, kept] of cases)
    assert.equal(messageOf([input], none), kept, JSON.stringify(input));
  // Linear in the line's length, whatever the line: 200,000 characters of each form.
  for (const unit of [
    '\x1b[',
    '\x1b[1',
    '\x1b]',
    '\x1b]x',
    '\x1bP',
    '\x9b',
    '\x9d',
    '\x1b(',
    '\x1b ',
    '\x1b[0m\n',
    '\n',
  ]) {
    const t0 = performance.now();
    messageOf([unit.repeat(Math.ceil(200_000 / unit.length))], none);
    assert.ok(
      performance.now() - t0 < 500,
      `${JSON.stringify(unit)}: ${performance.now() - t0} ms`
    );
  }
  // Substituted values are cleaned too.
  assert.equal(messageOf(['%s!', '\x1b[2Jboom'], none), 'boom!');
  assert.equal(messageOf(['\x1b[31m%s\x1b[0m', 'x\u0000y'], none), 'xy');
});

test('a message: a URL keeps its last path segment, or is <url> without a path', () => {
  const cases = [
    [
      'failed http://user:secret@10.0.0.5:6006/src/Button.tsx?t=123&token=abc#x',
      'failed Button.tsx',
    ],
    ['see https://cdn.x.com/a/b/chunk.js?v=1#x', 'see chunk.js'],
    ['failed to fetch http://localhost:6006', 'failed to fetch <url>'],
    ['failed to fetch http://localhost:6006/', 'failed to fetch <url>'],
    ['bad https://api.x.com/?token=abc here', 'bad <url> here'],
    ['bad https://api.x.com#frag', 'bad <url>'],
  ];
  for (const [input, kept] of cases) assert.equal(messageOf([input]), kept, input);
});

test('a message: an absolute path keeps its last segment, its folders may hold spaces', () => {
  const cases = [
    [
      'at /Users/some one/work/app/src/Card.tsx:10:5 and C:\\Users\\x\\a.ts',
      'at Card.tsx:10:5 and a.ts',
    ],
    ['see ~/notes/todo.md (or /@fs/home/u/p/y.js)', 'see todo.md (or y.js)'],
    ['at /Users/Jane Doe/proj/x.js:12:3 failed', 'at x.js:12:3 failed'],
    ['at C:\\Users\\John Smith\\proj\\x.js:1', 'at x.js:1'],
    ['~/proj/My Stuff/w.js broke', 'w.js broke'],
    ['in `/home/jane d/app/src/a.tsx`', 'in `a.tsx`'],
    ['list [/opt/x/y.js, /opt/x/z.js]', 'list [y.js, z.js]'],
    ['list [/opt/x/y.js,/opt/x/z.js]', 'list [y.js,z.js]'],
    ['Error:/var/folders/q/t.js;/tmp/a.js', 'Error:t.js;a.js'],
    ['<C:\\Temp\\x.js>', '<x.js>'],
    ['loading /a/b.js and /c/d.js', 'loading b.js and d.js'],
    ['at /src/Card.tsx?t=123&token=abc failed', 'at Card.tsx failed'],
    // A slash inside a word or a number, or between spaces, is no path.
    ['1/2 done and/or w/ care', '1/2 done and/or w/ care'],
    ['ratio 1 / 2 ok', 'ratio 1 / 2 ok'],
  ];
  for (const [input, kept] of cases) assert.equal(messageOf([input]), kept, input);
});

test('a message: a path under the home or workspace folder is cut to its last segment too; either folder alone is ~ or <workspace>', () => {
  const roots = localRoots({
    home: "/Users/Jane  O'Brien",
    workspace: "/Users/Jane  O'Brien/work/my app",
    caseless: false,
  });
  const cases = [
    ["x {/Users/Jane  O'Brien/work/my app/src/a.js}", 'x {a.js}'],
    ["at /Users/Jane  O'Brien/Documents/Client Acme/x.js", 'at x.js'],
    ["at file:///Users/Jane%20%20O'Brien/x.js failed", 'at x.js failed'],
    ["home is /Users/Jane  O'Brien", 'home is ~'],
    ["cwd /Users/Jane  O'Brien/work/my app", 'cwd <workspace>'],
    // At the end of a longer path, the folder is still its placeholder.
    ["/System/Volumes/Data/Users/Jane  O'Brien", '~'],
  ];
  for (const [input, kept] of cases) assert.equal(messageOf([input], roots), kept, input);
  const win = localRoots({ home: 'C:\\Users\\John Smith', workspace: null, caseless: false });
  assert.equal(messageOf(['at C:\\Users\\John Smith\\x.js:1'], win), 'at x.js:1');
  assert.equal(messageOf(['at file:///C:/Users/John%20Smith/x.js'], win), 'at x.js');
  // A folder of 1 character is left to the path pattern.
  assert.deepEqual(localRoots({ home: '/', workspace: null }), []);
});

test('a home folder is found with / or \\, percent-encoded, with either apostrophe and, caseless, in any case', () => {
  const home = "/Users/Jane  O'Brien";
  const exact = localRoots({ home, workspace: null, caseless: false });
  const caseless = localRoots({ home, workspace: null, caseless: true });
  /** @type {[string, ReturnType<typeof localRoots>][]} */
  const cases = [
    ["home \\Users\\Jane  O'Brien", exact],
    ['home %2FUsers%2fJane%20%20O%27Brien', exact],
    ['home /Users/Jane  O\u2019Brien', exact],
    ['home /Users/Jane%20%20O%E2%80%99Brien', exact],
    ["home /users/jane  o'brien", caseless],
  ];
  for (const [input, roots] of cases) assert.equal(messageOf([input], roots), 'home ~', input);
  const winHome = 'C:\\Users\\John Smith';
  const win = localRoots({ home: winHome, workspace: `${winHome}\\dev\\proj`, caseless: true });
  assert.equal(messageOf(['cwd c:\\users\\john smith'], win), 'cwd ~');
  // An object argument, as JSON.stringify writes it: each backslash doubled.
  assert.equal(messageOf([JSON.stringify({ cwd: winHome })], win), '{"cwd":"~"}');
  assert.equal(
    messageOf([JSON.stringify({ cwd: `${winHome}\\dev\\proj` })], win),
    '{"cwd":"<workspace>"}'
  );
  assert.equal(
    messageOf([JSON.stringify({ f: `${winHome}\\Documents\\x.js` })], win),
    '{"f":"x.js"}'
  );
});

test('a local folder is replaced wherever it occurs, also as the start of a longer name', () => {
  const jane = localRoots({ home: '/srv/jane', workspace: '/srv/jane/dev/proj', caseless: false });
  const cases = [
    ["cwd '/srv/jane'", "cwd '~'"],
    ["cwd '/srv/jane/dev/proj'", "cwd '<workspace>'"],
    [encodeURIComponent('/srv/jane/x.js'), '~%2Fx.js'],
    ['at /srv/jane@2/secret/x.js', 'at x.js'],
    ['at /srv/jane+x/s/y.js', 'at y.js'],
    ['at /srv/jane (old)/Clients/Acme/x.js', 'at x.js'],
    // Two paths under a folder: each is cut, and the text between them is kept.
    [
      'Cannot find /srv/jane/a.js imported from /srv/jane/b.js',
      'Cannot find a.js imported from b.js',
    ],
    [
      'loading /srv/jane/dev/proj/a.js and /srv/jane/dev/proj/b.js done',
      'loading a.js and b.js done',
    ],
    // JSON's escaped slash.
    [JSON.stringify({ p: '/srv/jane/x.js' }).replaceAll('/', '\\/'), '{"p":"x.js"}'],
    // A longer sibling name loses its start, and the path is cut as any other.
    ['x /srv/janet/z.js', 'x z.js'],
    ['at /srv/jane/dev/proj-old/secret/x.js', 'at x.js'],
    ['home /srv/jane then', 'home ~ then'],
  ];
  for (const [input, kept] of cases) {
    const out = messageOf([input], jane);
    assert.equal(out, kept, input);
    assert.ok(!out.includes('jane'), input);
  }
  assert.equal(
    messageOf(
      ["cwd '/Users/Jane  O'Brien'"],
      localRoots({ home: "/Users/Jane  O'Brien", workspace: null, caseless: false })
    ),
    "cwd '~'"
  );
});

test('a message: other paths follow the pattern, and its limits', () => {
  const none = localRoots({ home: null, workspace: null });
  const cases = [
    ['x */opt/a/b.js', 'x *b.js'],
    ['x !/opt/a/b.js', 'x !b.js'],
    ['x >/opt/a/b.js', 'x >b.js'],
    ['x {/opt/a/b.js}', 'x {b.js}'],
    ['x |/opt/a/b.js', 'x |b.js'],
    // Two spaces end a path; so does a URL's literal space.
    ['at /Volumes/My  Disk/x.js', 'at My  Disk/x.js'],
    ['at https://h.example/a b/c.js', 'at a b/c.js'],
    // A second path, `~/…` included, starts a path of its own.
    ['failed /srv/a.js then retried ~/b.js', 'failed a.js then retried b.js'],
  ];
  for (const [input, kept] of cases) assert.equal(messageOf([input], none), kept, input);
});

test('a message: localhost, an IPv4 address or [::1] with a port is <host>', () => {
  assert.equal(
    messageOf(['connect localhost:6006 and 127.0.0.1:8080 and [::1]:3000 then']),
    'connect <host> and <host> and <host> then'
  );
  // A file and its line is no host.
  assert.equal(messageOf(['Button.tsx:120 keys']), 'Button.tsx:120 keys');
});

test("a row's runtime: nothing said is no key; errors and warnings capped, the rest counted", () => {
  assert.equal(runtimeOf(undefined), undefined);
  assert.equal(runtimeOf(read({})), undefined);
  /** @type {RuntimeRead['errors']} */
  const many = Array.from({ length: KEEP }, (_, i) => ({ source: 'console', parts: [`e${i}`] }));
  /** @type {RuntimeRead['errors'][number]} */
  const first = { source: 'exception', parts: ['TypeError: x is undefined'] };
  const rt = /** @type {RuntimeSignals} */ (
    runtimeOf(
      read({
        errors: [first, ...many].slice(0, KEEP),
        errorCount: 14,
        warnings: [{ source: 'console', parts: ['deprecated'] }],
        longTasks: 2,
        longestMs: 120.6,
      })
    )
  );
  assert.equal(rt.errors.length, KEEP);
  assert.deepEqual(rt.errors[0], { source: 'exception', message: 'TypeError: x is undefined' });
  assert.deepEqual(rt.warnings, [{ source: 'console', message: 'deprecated' }]);
  assert.deepEqual(rt.more, { errors: 4, warnings: 0 });
  assert.deepEqual(rt.longTasks, { count: 2, longestMs: 121 });
  assert.deepEqual(runtimeCounts(rt), { errors: 14, warnings: 3 });
  assert.deepEqual(runtimeCounts(undefined), { errors: 0, warnings: 0 });
  // A page not read is one warning.
  assert.deepEqual(runtimeCounts({ errors: [], warnings: [], unread: true }), {
    errors: 0,
    warnings: 1,
  });
  // Long tasks alone are a warning.
  assert.deepEqual(runtimeOf(read({ longTasks: 1, longestMs: 60 })), {
    errors: [],
    warnings: [],
    longTasks: { count: 1, longestMs: 60 },
  });
});

test("a read that is not the hook's shape is unread, never a throw", async () => {
  const ok = read({ errors: [{ source: 'console', parts: ['x'] }] });
  assert.deepEqual(readOf(ok), ok);
  const bad = [
    'x',
    42,
    [],
    { ...ok, errors: 'x' },
    { ...ok, warnings: undefined },
    { ...ok, errors: [{ source: 'console', parts: [42] }] },
    { ...ok, errors: [{ source: 'console', parts: 'x' }] },
    { ...ok, errors: [{ source: 'other', parts: ['x'] }] },
    { ...ok, errors: [null] },
    { ...ok, errorCount: '3' },
    { ...ok, errorCount: -1 },
    { ...ok, warningCount: 1.5 },
    { ...ok, longTasks: '3' },
    { ...ok, longTasks: Number.POSITIVE_INFINITY },
    { ...ok, longestMs: Number.NaN },
    { ...ok, longestMs: '60' },
  ];
  for (const b of bad) {
    assert.equal(readOf(b), null, JSON.stringify(b));
    assert.deepEqual(runtimeOf(b), { errors: [], warnings: [], unread: true }, JSON.stringify(b));
  }
  // Bounded as the hook bounds it: 10 messages, 8 parts of 1000 characters.
  const big = readOf(
    read({
      errors: Array.from({ length: 30 }, () => ({
        source: 'console',
        parts: Array.from({ length: 20 }, () => 'y'.repeat(5000)),
      })),
      errorCount: 30,
    })
  );
  assert.equal(big?.errors.length, KEEP);
  assert.equal(big?.errors[0].parts.length, 8);
  assert.equal(big?.errors[0].parts[0].length, 1000);
  assert.deepEqual(runtimeOf(UNREADABLE), { errors: [], warnings: [], unread: true });
  // A window that could not be read before a reload marks the last story unread, and asks for a
  // fresh page.
  assert.deepEqual(tailOf([UNREADABLE]), {
    runtime: { errors: [], warnings: [], unread: true },
    fresh: true,
  });
});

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

test("a switch's windows: added to the last story; one not in the hook's shape is unread and asks for a fresh page", () => {
  const ok = read({ warnings: [{ source: 'console', parts: ['late'] }] });
  assert.deepEqual(tailOf([]), { runtime: undefined, fresh: false });
  assert.deepEqual(tailOf([null, ok, undefined]), {
    runtime: { errors: [], warnings: [{ source: 'console', message: 'late' }] },
    fresh: false,
  });
  assert.deepEqual(tailOf([ok, { errors: 'x' }]), {
    runtime: {
      errors: [],
      warnings: [{ source: 'console', message: 'late' }],
      unread: true,
    },
    fresh: true,
  });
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

test("a row's runtime counts, as the engine counts them (test/fixtures/runtime-counts.json)", () => {
  /** @type {{ cases: { why: string, row: CheckRow, counts: [number, number] }[] }} */
  const { cases } = JSON.parse(
    readFileSync(new URL('fixtures/runtime-counts.json', import.meta.url), 'utf8')
  );
  assert.ok(cases.length >= 6);
  for (const c of cases) {
    const { errors, warnings } = rowRuntimeCounts(c.row);
    assert.deepEqual([errors, warnings], c.counts, c.why);
  }
  // What the check's summary counts: the rows, checked ones only.
  const s = summarize(cases.map((c) => c.row));
  assert.equal(s.runtimeErrors, cases.filter((c) => c.counts[0] > 0).length);
  assert.equal(s.runtimeWarnings, cases.filter((c) => c.counts[0] === 0 && c.counts[1] > 0).length);
});

const entry = { id: 'a--b@light', story: 'a--b', mode: 'light' };
const passing = { id: entry.id, pass: true, metrics: { ssim: 1 }, color: null };
const boom = /** @type {RuntimeSignals} */ ({
  errors: [{ source: 'exception', message: 'Error: boom' }],
  warnings: [],
});
const warned = /** @type {RuntimeSignals} */ ({
  errors: [],
  warnings: [{ source: 'console', message: 'careful' }],
});

test('the row carries the render’s runtime beside its verdict, which it does not change', () => {
  const row = buildRow(entry, passing, { png: null, ms: 1, runtime: boom }, null, {}, null);
  assert.equal(row.pass, true);
  assert.deepEqual(row.runtime, boom);
  assert.equal('runtime' in buildRow(entry, passing, { ms: 1 }, null, {}, null), false);
  const s = summarize([
    { ...row },
    { id: 'w', pass: true, runtime: warned },
    { id: 'q', pass: true },
    { id: 'skip', pass: true, skipped: true, runtime: boom },
  ]);
  assert.equal(s.runtimeErrors, 1);
  assert.equal(s.runtimeWarnings, 1);
  assert.equal('runtimeErrors' in summarize([{ id: 'q', pass: true }]), false);
});

test('the runtime gate: an error fails even when the pixels pass; warnings never; off fails nothing', () => {
  const rows = [
    { id: 'x', pass: true, runtime: boom },
    { id: 'y', pass: true, runtime: warned },
    { id: 'z', pass: true },
  ];
  const e = resolveEnforcement(proj(undefined), { env: {} });
  assert.equal(e.gates.runtime, 'enforce');
  const found = checkFindings(rows);
  assert.deepEqual(
    found.find((f) => f.gate === 'runtime'),
    { gate: 'runtime', exit: 1, count: 1, what: 'entry with runtime errors' }
  );
  const o = outcome(e, found);
  assert.equal(o.exit, 1);
  assert.deepEqual(o.enforcedFailures, [
    { gate: 'runtime', count: 1, what: 'entry with runtime errors' },
  ]);
  // Warnings only: the gate passes.
  assert.equal(outcome(e, checkFindings([rows[1], rows[2]])).exit, 0);
  // An approval accepts pixels, never an error; a row the run did not check counts for nothing.
  assert.equal(
    outcome(
      e,
      checkFindings([{ id: 'x', pass: false, approved: { at: 't', batch: 'b' }, runtime: boom }])
    ).exit,
    1
  );
  assert.equal(
    outcome(e, checkFindings([{ id: 'x', pass: true, skipped: true, runtime: boom }])).exit,
    0
  );
  // `off`: reported, failing nothing; `warn`: the advisory exit.
  const off = resolveEnforcement(proj({ gates: { runtime: 'off' } }), { env: {} });
  assert.equal(outcome(off, found).exit, 0);
  const warn = resolveEnforcement(
    proj({ gates: { runtime: 'warn' } }, { 'enforcement.gates.runtime': 'project config' }),
    { env: {} }
  );
  const w = outcome(warn, found);
  assert.equal(w.exit, 0);
  assert.equal(w.advisory, true);
  assert.equal(checkCounts(rows).runtimeErrors, 1);
  assert.equal(checkCounts(rows).a11yNew, 0, 'the a11y count is the a11y gate’s only');
  assert.doesNotThrow(() => checkEnforcementConfig({ gates: { runtime: 'off' } }));
  assert.throws(
    () => checkEnforcementConfig({ gates: { runtime: 'never' } }),
    /gates\.runtime must be/
  );
});

test('the check’s runtime lines and summary part', () => {
  const rows = [
    { id: 'x', pass: true, runtime: { ...boom, more: { errors: 2, warnings: 0 } } },
    { id: 'y', pass: true, runtime: warned },
    { id: 'z', pass: true },
  ];
  const lines = runtimeLines(rows);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^ {2}RUNTIME x +Error: boom \(\+2 more\)$/);
  assert.match(
    lines[1],
    /^\[check\] runtime: 1 entry with warnings only .*alerts, never a failure \(y\)$/
  );
  assert.match(runtimeLines(rows, { off: true }).join('\n'), /the runtime gate is off/);
  assert.deepEqual(runtimeLines([{ id: 'z', pass: true }]), []);
  assert.equal(runtimeText(rows), ' · runtime 3 errors, 1 warning');
  assert.equal(runtimeText([{ id: 'z', pass: true }]), '');
});

test('runtimeRefused: a render with a runtime error is no baseline, unless the gate is off', () => {
  const results = [
    { id: 'x', png: 'x.png', runtime: boom },
    { id: 'y', png: 'y.png', runtime: warned },
    { id: 'z', png: null, error: 'storybook-error: …', runtime: boom },
  ];
  assert.deepEqual(runtimeRefused(results, 'enforce'), [
    { id: 'x', why: 'runtime error: Error: boom' },
  ]);
  assert.deepEqual(runtimeRefused(results, 'off'), []);
  assert.equal(runtimeRefused(results, 'warn').length, 1);
});

test('two runtimes merged: lists capped with the rest counted, long tasks added, unread kept', () => {
  assert.equal(mergeRuntime(undefined, undefined), undefined);
  assert.equal(mergeRuntime(boom, undefined), boom);
  const tenErrors = /** @type {RuntimeSignals} */ ({
    errors: Array.from({ length: KEEP }, (_, i) => ({ source: 'console', message: `e${i}` })),
    warnings: [],
    more: { errors: 2, warnings: 0 },
    longTasks: { count: 1, longestMs: 80 },
  });
  const m = /** @type {RuntimeSignals} */ (
    mergeRuntime(tenErrors, {
      ...boom,
      warnings: warned.warnings,
      longTasks: { count: 2, longestMs: 120 },
      unread: true,
    })
  );
  assert.equal(m.errors.length, KEEP);
  assert.deepEqual(m.warnings, warned.warnings);
  assert.deepEqual(m.more, { errors: 3, warnings: 0 });
  assert.deepEqual(m.longTasks, { count: 3, longestMs: 120 });
  assert.equal(m.unread, true);
  assert.deepEqual(runtimeCounts(m), { errors: 13, warnings: 5 });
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

test("the bidirectional controls are Unicode's Bidi_Control, exactly", () => {
  const ours = new RegExp(`^[${BIDI_CLASS}]$`);
  const unicode = /^\p{Bidi_Control}$/u;
  /** @type {number[]} */
  const differ = [];
  for (let cp = 0; cp <= 0x10ffff; cp++) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue;
    const ch = String.fromCodePoint(cp);
    if (ours.test(ch) !== unicode.test(ch)) differ.push(cp);
  }
  assert.deepEqual(differ, []);
  assert.equal(
    Array.from({ length: 0x3000 }, (_, cp) => String.fromCodePoint(cp)).filter((c) =>
      unicode.test(c)
    ).length,
    12
  );
});
