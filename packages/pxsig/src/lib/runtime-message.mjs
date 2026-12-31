/**
 * lib/runtime-message.mjs — one of a page's messages as a row's `runtime` keeps it (docs/spec.md,
 * "Runtime signals"; lib/runtime.mjs): the console's substitutions applied, its first line with
 * text, without escape sequences, control or bidirectional characters, the home and workspace
 * folders, URLs, absolute paths and local hosts reduced, and bounded.
 */
import { homedir } from 'node:os';
import { BIDI_CLASS } from './bidi.mjs';

/** Each local folder as a pattern that finds it in a message, with the placeholder for it. */
/** @typedef {[pattern: RegExp, placeholder: string][]} LocalRoots */

const HOME_MARK = '\u0001H\u0001';
const WORKSPACE_MARK = '\u0001W\u0001';
const MARKS = String.raw`\u0001[HW]\u0001`;

/** `%2f`, either case of each hex letter: a byte as a URL writes it. */
const pct = (/** @type {number} */ byte) =>
  `%${byte
    .toString(16)
    .toUpperCase()
    .padStart(2, '0')
    .replace(/[A-F]/g, (h) => `[${h}${h.toLowerCase()}]`)}`;

/**
 * One character of a folder, as a message may spell it: itself, or percent-encoded. A separator
 * may also be JSON's `\/` or, inside the folder, two backslashes (`JSON.stringify` of an object);
 * the first one is a single character, so `file:///` stays a URL's start.
 */
const charPattern = (/** @type {string} */ ch, /** @type {number} */ at) => {
  if (ch === '/' || ch === '\\')
    return String.raw`(?:\\/|[\\/]${at ? '{1,2}' : ''}|${pct(0x2f)}|${pct(0x5c)})`;
  // A typographic apostrophe stands for a straight one, and the other way round.
  if (ch === "'" || ch === '\u2019')
    return `(?:['\u2019]|${pct(0x27)}|${pct(0xe2)}${pct(0x80)}${pct(0x99)})`;
  const lit = ch.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
  const bytes = [...new TextEncoder().encode(ch)];
  return /^[A-Za-z0-9]$/.test(ch) ? lit : `(?:${lit}|${bytes.map(pct).join('')})`;
};

/**
 * The folders a message must never name: the home folder (`~`) and the workspace
 * (`<workspace>`). Each is matched as written, with either `/` or `\` between its parts (or `%2F`,
 * `%5C`, as `encodeURIComponent` writes them, and the JSON forms `charPattern` lists), with any
 * other character percent-encoded (`%20`, `%27`), with a typographic apostrophe for a straight one,
 * and, on macOS and Windows (`caseless`), in any letter case. It is replaced wherever it occurs, also where it is only the
 * start of a longer name (home `/srv/jan` in `/srv/jane/x.js`): privacy before looks. A folder
 * shorter than 2 characters (`/`) is left to the path pattern.
 * @param {{ home?: string | null, workspace?: string | null, caseless?: boolean }} [where]
 *   default: this user's home, the folder pxsig runs in, caseless on darwin and win32
 * @returns {LocalRoots}
 */
export function localRoots({
  home = homedir(),
  workspace = process.cwd(),
  caseless = process.platform === 'darwin' || process.platform === 'win32',
} = {}) {
  /** @type {[string, string][]} */
  const dirs = [];
  for (const [dir, mark] of /** @type {const} */ ([
    [home, HOME_MARK],
    [workspace, WORKSPACE_MARK],
  ])) {
    const d = (dir ?? '').replace(/[\\/]+$/, '');
    if (d.length >= 2) dirs.push([d, mark]);
  }
  // Longest first, so a workspace inside the home folder is named as the workspace.
  dirs.sort((a, b) => b[0].length - a[0].length);
  return dirs.map(([d, mark]) => [
    new RegExp(Array.from(d, charPattern).join(''), caseless ? 'gi' : 'g'),
    mark,
  ]);
}

/** @type {LocalRoots | null} */
let defaultRoots = null;

/** UTF-16 code units kept of a message's first line, its `…` included. */
export const MAX_CHARS = 200;

/** `%s`-style substitutions, as console formats its first argument. */
const SUBST = /%[sdifoOc%]/g;

/**
 * What a message keeps of a URL and of a path, once the home and workspace folders are replaced
 * (a path that starts at one of their placeholders is cut like any other). A URL ends at
 * whitespace, a quote, a parenthesis, an angle bracket or a backtick (so a URL with a literal space
 * keeps what follows the space); it becomes its last path segment without query or fragment, or
 * `<url>` when it has no path. An absolute path (`/…`, `~/…`, `C:\…`, `\\…`) at the start or
 * after whitespace or one of `` ( ' " = @ ` [ , : ; < > { | * ! `` becomes its last segment
 * without query or fragment. A segment ends where a URL does, or at `,` or `;`; a folder's name may
 * hold single spaces, each before a word without `:` (`/Volumes/My Disk/x.js` becomes `x.js`; two
 * spaces or an apostrophe end the path). `localhost`, an IPv4 address or `[::1]`, with a port,
 * becomes `<host>`.
 */
const URL_RE = /\b[a-z][a-z0-9+.-]*:\/\/[^\s'"()<>`]+/gi;
const SEGC = String.raw`[^\\/\s'"()<>,;\`]`;
const SEG = `${SEGC}+`;
// A word after a space in a folder's name: no `:`, so a drive (`C:\`) starts a new path, and no
// `~` or placeholder, so a second path is not swallowed with the text before it.
const WORD = String.raw`[^\\/\s'"()<>,;:\`~\u0001]+`;
// After a placeholder, a word may be in parentheses too (`~ (old)/x.js`): it goes with the path.
const MARK_WORD = String.raw`[^\\/\s'"<>,;:\`~\u0001]+`;
const PATH_RE = new RegExp(
  String.raw`(^|[\s('"=@\`\[,:;<>{|*!]|(?=${MARKS}))((?:~|[A-Za-z]:|${MARKS}${SEGC}*(?: ${MARK_WORD})*)?(?:[\\/]+${SEG}(?: ${WORD})*(?=[\\/]))*[\\/]+${SEG})`,
  'g'
);
const HOST_RE = /(?<![\w.-])(?:localhost|\d{1,3}(?:\.\d{1,3}){3}|\[::1\]):\d{1,5}\b/gi;

/** @param {string} p a path's text */
const lastSegment = (p) => {
  const parts = p
    .replace(/[?#].*$/, '')
    .split(/[\\/]+/)
    .filter(Boolean);
  const last = parts.length ? parts[parts.length - 1] : '';
  // A local folder at the end of a longer path (`/System/Volumes/Data` + home) is its placeholder.
  return new RegExp(MARKS).exec(last)?.[0] ?? last;
};

/** @param {string} u a URL: its last path segment, or `<url>` when it has none */
const urlSegment = (u) => lastSegment(u.replace(/^[^:]+:\/\/[^/?#]*/, '')) || '<url>';

/**
 * ECMA-48 escape sequences, removed from each of a message's lines (`cleanLine`; they hold no
 * text: libraries colour the errors they forward to the console): a control sequence
 * (CSI: `ESC [` or `\x9b`, parameter and intermediate bytes, up to its final byte, such as a
 * colour or a cursor move); a
 * control string (OSC `ESC ]` or `\x9d`, a title or a link; DCS `ESC P` or `\x90`; SOS `ESC X` or
 * `\x98`; PM `ESC ^` or `\x9e`; APC `ESC _` or `\x9f`) up to its terminator, BEL, ST (`ESC \` or
 * `\x9c`), or the next ESC or the line's end when there is none; and any other escape sequence,
 * `ESC`, intermediate bytes (`\x20-\x2f`) and a final byte (`\x30-\x7e`), such as `ESC ( B` or
 * `ESC 7`. Each part is a single character class run, so the time is linear in the line's length.
 */
const ESCAPE_RE =
  // oxlint-disable-next-line no-control-regex -- matching escape sequences is the point
  /(?:\x1b\[|\x9b)[\x30-\x3f]*[\x20-\x2f]*[\x40-\x7e]?|(?:\x1b[\]PX^_]|[\x90\x98\x9d-\x9f])[^\x07\x1b\x9c]*(?:\x07|\x1b\\|\x9c)?|\x1b[\x20-\x2f]*[\x30-\x7e]/g;
/** Where a line ends: `\n`, `\r` alone or before `\n`, NEL, U+2028 and U+2029. */
const LINE_END = /\r\n?|[\n\x85\u2028\u2029]/;
/** Unicode's Bidi_Control characters (lib/bidi.mjs): they reorder what a reader sees. */
const BIDI_RE = new RegExp(`[${BIDI_CLASS}]`, 'g');
/** C0 controls, DEL and C1 controls (tab, vertical tab and form feed become spaces first). */
// oxlint-disable-next-line no-control-regex -- control characters are what this removes
const CONTROL_RE = /[\x00-\x1f\x7f-\x9f]/g;
/**
 * A surrogate without its other half: no code point, and the engine's JSON reader (serde_json)
 * refuses check.json when a string holds one.
 */
const LONE_SURROGATE_RE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/**
 * `s` cut to at most `n` UTF-16 code units, never between the two halves of a surrogate pair (a
 * code point above U+FFFF, such as most emoji): a cut that would fall there is one unit earlier.
 * @param {string} s
 * @param {number} n
 */
export const cutText = (s, n) => {
  if (s.length <= n) return s;
  const c = s.charCodeAt(n - 1);
  return s.slice(0, c >= 0xd800 && c <= 0xdbff ? n - 1 : n);
};

/**
 * A line without what holds no text: its escape sequences (`ESCAPE_RE`) removed, tabs as spaces,
 * the other control characters and the bidirectional controls removed (a terminal acts on the
 * controls, XML 1.0 forbids the C0 ones, the bidirectional ones reorder what a reader sees), and
 * trimmed.
 * @param {string} l one line (no `LINE_END` in it)
 */
const cleanLine = (l) =>
  l
    .replace(ESCAPE_RE, '')
    .replace(/[\t\v\f]/g, ' ')
    .replace(CONTROL_RE, '')
    .replace(BIDI_RE, '')
    .trim();

/**
 * One message, as the row keeps it: the console's substitutions applied, then the first line that
 * is not empty once cleaned (`cleanLine`), the home and workspace folders
 * replaced (`~`, `<workspace>`, wherever they occur), then URLs, absolute paths and local hosts
 * reduced as above, a lone surrogate as U+FFFD (`LONE_SURROGATE_RE`), at most `MAX_CHARS` UTF-16
 * code units (`cutText`, so a code point is never cut in half).
 * @param {readonly string[]} parts the call's arguments, as the page wrote them
 * @param {LocalRoots} [roots] default: `localRoots()`
 */
export function messageOf(parts, roots = (defaultRoots ??= localRoots())) {
  const [first = '', ...rest] = parts;
  let i = 0;
  let text = first.replace(SUBST, (m) => {
    if (m === '%%') return '%';
    if (m === '%c') {
      i++;
      return '';
    }
    return i < rest.length ? rest[i++] : m;
  });
  if (i < rest.length) text = [text, ...rest.slice(i)].join(' ');
  // Cut into lines first, so an escape sequence never reaches past one; a line that only coloured
  // or moved the cursor (`ESC[0m`, `ESC[2K` before `\r`) is empty once cleaned, and skipped. Each
  // line is cleaned once and the loop stops at the first with text: linear in the text's length.
  let line = '';
  for (const l of text.split(LINE_END)) if ((line = cleanLine(l))) break;
  // Placeholders first: a path that starts with one is cut to its last segment like any other.
  for (const [re, mark] of roots) line = line.replace(re, mark);
  const clean = line
    .replace(URL_RE, (u) => urlSegment(u))
    .replace(
      PATH_RE,
      (/** @type {string} */ _m, /** @type {string} */ pre, /** @type {string} */ p) =>
        pre + lastSegment(p)
    )
    .replace(HOST_RE, '<host>')
    .split(HOME_MARK)
    .join('~')
    .split(WORKSPACE_MARK)
    .join('<workspace>')
    .replace(LONE_SURROGATE_RE, '\ufffd');
  return clean.length > MAX_CHARS ? `${cutText(clean, MAX_CHARS - 1)}…` : clean;
}
