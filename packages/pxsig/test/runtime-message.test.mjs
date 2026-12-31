// A page's messages as a row keeps them (lib/runtime-message.mjs): the console's substitutions,
// the first line with text, escape sequences, control and bidirectional characters removed, the
// home and workspace folders, URLs, absolute paths and local hosts reduced, bounded. In process.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localRoots, MAX_CHARS, messageOf } from '../src/lib/runtime-message.mjs';
import { BIDI_CLASS } from '../src/lib/bidi.mjs';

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

test('a message is well-formed: a cut never splits a surrogate pair, a lone surrogate is U+FFFD', () => {
  const none = localRoots({ home: null, workspace: null });
  const wellFormed = (/** @type {string} */ m) =>
    !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(m);
  // The cut, at MAX_CHARS - 1 code units, falls between the emoji's two halves.
  const cut = messageOf(['x'.repeat(MAX_CHARS - 2) + '😀tail'], none);
  assert.equal(cut, `${'x'.repeat(MAX_CHARS - 2)}…`);
  assert.ok(wellFormed(cut));
  // One unit earlier the whole emoji fits.
  assert.equal(
    messageOf(['x'.repeat(MAX_CHARS - 3) + '😀tail'], none),
    `${'x'.repeat(MAX_CHARS - 3)}😀…`
  );
  for (const [logged, kept] of [
    ['lone \ud800 here', 'lone \ufffd here'],
    ['lone \udc00 here', 'lone \ufffd here'],
    ['swapped \udc00\ud800', 'swapped \ufffd\ufffd'],
    ['end \ud83d', 'end \ufffd'],
    ['pair 😀 kept', 'pair 😀 kept'],
  ]) {
    const m = messageOf([logged], none);
    assert.equal(m, kept, JSON.stringify(logged));
    assert.ok(wellFormed(m));
  }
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
