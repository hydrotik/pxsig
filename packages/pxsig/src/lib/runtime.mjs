/**
 * lib/runtime.mjs — a row's `runtime` (docs/spec.md, "Runtime signals"): what a story's page said
 * while it rendered, as lib/capture/runtime.mjs read it, made bounded, with the home and workspace
 * folders, URLs, absolute paths and local hosts reduced; its counts, and the check's lines about
 * it. Errors fail the `runtime` gate (lib/enforcement); warnings are alerts only.
 */
import { homedir } from 'node:os';
import { BIDI_CLASS } from './bidi.mjs';
/** @import { CheckRow, RuntimeRead, RuntimeSignals } from '../types.js' */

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

/**
 * React's development warnings, as React 18 and 19 log them with `console.error`: the format string
 * (its first argument), React 18's `Warning: ` prefix removed. They appear only in development
 * builds, so the page records them as warnings (source `react`), never as errors. Each pattern is
 * anchored at the start of one of React's own messages and accepts the format (`%s`) or a value in
 * its place; anything else, `Warning: ` text of another library included, stays an error, and so
 * do React development messages not listed here, such as `Maximum update depth exceeded`.
 */
export const REACT_DEV_WARNINGS = [
  // Lists and keys
  /^Each child in a list should have a unique "key" prop/,
  /^Encountered two children with the same key, `/,
  /^(?:%s|[\w$.]+): `key` is not a prop\./,
  /^A props object containing a "key" prop is being spread into JSX/,
  // act() in tests
  /^An update to (?:%s|[\w$.]+) inside a test was not wrapped in act\(\.\.\.\)/,
  /^A suspended resource finished loading inside a test, but the event was not wrapped in act\(\.\.\.\)/,
  // DOM properties, attributes and event handlers
  /^Invalid DOM property `/,
  /^React does not recognize the `(?:%s|[^`]+)` prop on a DOM element\./,
  /^Invalid values? for props? (?:%s|\S+) on <(?:%s|[^>]+)> tag\./,
  /^(?:Invalid|Unknown) ARIA attribute `/,
  /^Invalid aria props? (?:%s|\S+) on <(?:%s|[^>]+)> tag\./,
  /^(?:Invalid|Unknown) event handler property `/,
  /^Unsupported (?:vendor-prefixed )?style property /,
  /^Received (?:`(?:%s|[^`]*)`|NaN|an empty string|the string `(?:%s|[^`]*)`) for (?:a non-boolean attribute|a boolean attribute|the boolean attribute|the `(?:%s|[^`]*)` attribute)/,
  // DOM nesting
  /^validateDOMNesting\(\.\.\.\): /,
  /^In HTML, (?:(?:whitespace )?text nodes|%s|<[^>]+>) cannot be a (?:child|descendant) of </,
  // Forms
  /^A component is changing (?:an uncontrolled input to be controlled|a controlled input to be uncontrolled)\./,
  /^You provided a `(?:value|checked)` prop to a form field without an `onChange` handler\./,
  /^`value` prop on `(?:%s|[^`]+)` should not be null\./,
  // Updates while rendering
  /^Cannot update a component \(`(?:%s|[^`]+)`\) while rendering a different component/,
  // Deprecated and legacy APIs (the renamed lifecycles React logs with console.warn already)
  /^Using UNSAFE_component\w+ in strict mode is not recommended/,
  /^(?:%s|[\w$.]+): Support for defaultProps will be removed from (?:function|memo) components/,
  /^Accessing element\.ref was removed in React 19\./,
  /^Function components cannot be given refs\./,
  // React 18's prop types
  /^Failed (?:%s|prop|context) type: /,
];

/** Messages kept per kind and entry; the rest are only counted. */
export const KEEP = 10;
/** Arguments the page keeps of a message, and characters of each (lib/capture/runtime.mjs). */
export const READ_PARTS = 8;
export const READ_PART_CHARS = 1000;
/** Characters kept of a message's first line. */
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
 * reduced as above, at most `MAX_CHARS` characters.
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
    .join('<workspace>');
  return clean.length > MAX_CHARS ? `${clean.slice(0, MAX_CHARS - 1)}…` : clean;
}

const SOURCES = new Set(['exception', 'rejection', 'console', 'react']);
/** @param {unknown} n */
const isCount = (n) => Number.isSafeInteger(n) && /** @type {number} */ (n) >= 0;

/**
 * A read as the page returned it, if it has the shape the hook writes (lib/capture/runtime.mjs),
 * bounded as the hook bounds it (`KEEP`, `READ_PARTS`, `READ_PART_CHARS`); null otherwise. The
 * hook is a writable property of the page's `window`, so a story can replace it: such a read
 * counts as not read (`unread`), never as a throw.
 * @param {unknown} v
 * @returns {RuntimeRead | null}
 */
export function readOf(v) {
  if (typeof v !== 'object' || v === null) return null;
  const r = /** @type {Record<string, unknown>} */ (v);
  /** @param {unknown} list */
  const messages = (list) => {
    if (!Array.isArray(list)) return null;
    /** @type {RuntimeRead['errors']} */
    const out = [];
    for (const m of list.slice(0, KEEP)) {
      if (typeof m !== 'object' || m === null) return null;
      const { source, parts } = /** @type {{ source?: unknown, parts?: unknown }} */ (m);
      if (typeof source !== 'string' || !SOURCES.has(source)) return null;
      if (!Array.isArray(parts) || !parts.every((p) => typeof p === 'string')) return null;
      out.push({
        source: /** @type {RuntimeRead['errors'][number]['source']} */ (source),
        parts: parts.slice(0, READ_PARTS).map((p) => p.slice(0, READ_PART_CHARS)),
      });
    }
    return out;
  };
  const errors = messages(r.errors);
  const warnings = messages(r.warnings);
  const { errorCount, warningCount, longTasks, longestMs } = r;
  if (!errors || !warnings || ![errorCount, warningCount, longTasks].every(isCount)) return null;
  if (typeof longestMs !== 'number' || !Number.isFinite(longestMs) || longestMs < 0) return null;
  return {
    errors,
    warnings,
    errorCount: /** @type {number} */ (errorCount),
    warningCount: /** @type {number} */ (warningCount),
    longTasks: /** @type {number} */ (longTasks),
    longestMs,
  };
}

/**
 * What lib/capture/runtime.mjs `readRuntime` and render.mjs's story switch give for a window that
 * could not be read: the read failed (the page navigating, the hook deleted or replaced, a `take`
 * that throws), took over 2 s, or is not the hook's shape (`readOf`). `runtimeOf` and `tailOf` make
 * it `unread`, as against null or undefined, no read taken.
 */
export const UNREADABLE = Object.freeze({ unreadable: /** @type {const} */ (true) });

/** What a row says when its page's messages could not be read: one warning. */
const UNREAD = () => ({ errors: [], warnings: [], unread: /** @type {const} */ (true) });

/**
 * The row's `runtime` from a read: undefined when no read was taken or nothing was said, `unread`
 * when the window could not be read (`UNREADABLE`, or anything else not the hook's shape).
 * @param {unknown} value the page's read
 * @param {LocalRoots} [roots] the folders its messages must not name (`localRoots`)
 * @returns {RuntimeSignals | undefined}
 */
export function runtimeOf(value, roots) {
  if (value === null || value === undefined) return undefined;
  const read = readOf(value);
  if (!read) return UNREAD();
  const pick = (/** @type {RuntimeRead['errors']} */ list) =>
    list.slice(0, KEEP).map((m) => ({ source: m.source, message: messageOf(m.parts, roots) }));
  const errors = pick(read.errors ?? []);
  const warnings = pick(read.warnings ?? []);
  const moreErrors = Math.max(0, (read.errorCount ?? 0) - errors.length);
  const moreWarnings = Math.max(0, (read.warningCount ?? 0) - warnings.length);
  const long = read.longTasks ?? 0;
  if (!errors.length && !warnings.length && !moreErrors && !moreWarnings && !long) return undefined;
  return {
    errors,
    warnings,
    ...(moreErrors || moreWarnings ? { more: { errors: moreErrors, warnings: moreWarnings } } : {}),
    ...(long ? { longTasks: { count: long, longestMs: Math.round(read.longestMs ?? 0) } } : {}),
  };
}

/**
 * What a story switch's windows add to the last story's `runtime` (render.mjs: what it said after
 * its read and while Storybook tore it down), and whether one could not be read (`UNREADABLE`, or
 * not the hook's shape; `fresh`: the last story is `unread`, and the next entry starts on a fresh
 * page). null or undefined, no read taken, adds nothing.
 * @param {readonly unknown[]} tail the windows as the page returned them
 * @param {LocalRoots} [roots]
 * @returns {{ runtime: RuntimeSignals | undefined, fresh: boolean }}
 */
export function tailOf(tail, roots) {
  /** @type {RuntimeSignals | undefined} */
  let runtime;
  let fresh = false;
  for (const w of tail) {
    if (w === null || w === undefined) continue;
    const read = readOf(w);
    if (!read) fresh = true;
    runtime = mergeRuntime(runtime, read ? runtimeOf(read, roots) : UNREAD());
  }
  return { runtime, fresh };
}

/**
 * Two renders' or windows' `runtime` as one (a story's teardown after its read, a retry's render):
 * the lists kept up to `KEEP`, the rest counted, long tasks added up, `unread` if either was.
 * @param {RuntimeSignals | undefined} a
 * @param {RuntimeSignals | undefined} b
 * @returns {RuntimeSignals | undefined}
 */
export function mergeRuntime(a, b) {
  if (!a || !b) return a ?? b;
  const join = (/** @type {'errors' | 'warnings'} */ k) => {
    const all = [...a[k], ...b[k]];
    return {
      kept: all.slice(0, KEEP),
      more: all.length - Math.min(all.length, KEEP) + (a.more?.[k] ?? 0) + (b.more?.[k] ?? 0),
    };
  };
  const errors = join('errors');
  const warnings = join('warnings');
  const count = (a.longTasks?.count ?? 0) + (b.longTasks?.count ?? 0);
  return {
    errors: errors.kept,
    warnings: warnings.kept,
    ...(errors.more || warnings.more
      ? { more: { errors: errors.more, warnings: warnings.more } }
      : {}),
    ...(count
      ? {
          longTasks: {
            count,
            longestMs: Math.max(a.longTasks?.longestMs ?? 0, b.longTasks?.longestMs ?? 0),
          },
        }
      : {}),
    ...(a.unread || b.unread ? { unread: true } : {}),
  };
}

/**
 * How many errors and warnings a row's `runtime` holds (the ones kept and the ones only counted);
 * every long task is one warning, and so is a page whose messages could not be read (`unread`).
 * @param {RuntimeSignals | null | undefined} rt
 */
export function runtimeCounts(rt) {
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

/**
 * A row's runtime counts: `runtimeCounts` of its `runtime`, nothing for a skipped row (its
 * `runtime` is an earlier check's, and the counts are of the checked rows: docs/spec.md, "Runtime
 * signals"). The engine's `counts` (crates/pxsig-cli/src/report_runtime.rs) and the dashboard's
 * `runtimeCounts` (src/inspector/runtime-counts.ts) are the same rule, held to it by
 * test/fixtures/runtime-counts.json.
 * @param {{ skipped?: boolean, runtime?: RuntimeSignals | null }} row
 */
export const rowRuntimeCounts = (row) => runtimeCounts(row.skipped ? undefined : row.runtime);

/** @param {number} n @param {string} one @param {string} many */
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The check's runtime lines: one per entry with an error (it fails the `runtime` gate), then one
 * line for the entries with warnings only (alerts). Nothing when no row has either.
 * @param {readonly CheckRow[]} rows the checked rows
 * @param {{ off?: boolean }} [gate] the runtime gate is off: the errors are listed, not failing
 */
export function runtimeLines(rows, { off = false } = {}) {
  /** @type {string[]} */
  const out = [];
  const withErrors = rows.filter((r) => rowRuntimeCounts(r).errors > 0);
  for (const r of withErrors.slice(0, 20)) {
    const rt = /** @type {RuntimeSignals} */ (r.runtime);
    const n = runtimeCounts(rt).errors;
    out.push(
      `  RUNTIME ${r.id.padEnd(60)} ${rt.errors[0]?.message ?? 'error'}${n > 1 ? ` (+${n - 1} more)` : ''}`
    );
  }
  if (withErrors.length > 20) out.push(`  … ${withErrors.length - 20} more with runtime errors`);
  if (withErrors.length && off)
    out.push(
      `[check] runtime: ${plural(withErrors.length, 'entry', 'entries')} with errors; the runtime gate is off (enforcement.gates.runtime), so they do not fail the check`
    );
  const warned = rows.filter(
    (r) => rowRuntimeCounts(r).errors === 0 && rowRuntimeCounts(r).warnings > 0
  );
  if (warned.length)
    out.push(
      `[check] runtime: ${plural(warned.length, 'entry', 'entries')} with warnings only (console.warn, React development warnings, tasks over 50 ms, a page not read): alerts, never a failure (${warned
        .slice(0, 3)
        .map((r) => r.id)
        .join(', ')}${warned.length > 3 ? ', …' : ''})`
    );
  return out;
}

/**
 * The summary line's runtime part, ` · runtime 2 errors, 3 warnings`, or '' when no row has any.
 * @param {readonly CheckRow[]} rows the checked rows
 */
export function runtimeText(rows) {
  let errors = 0;
  let warnings = 0;
  for (const r of rows) {
    const c = rowRuntimeCounts(r);
    errors += c.errors;
    warnings += c.warnings;
  }
  if (!errors && !warnings) return '';
  return ` · runtime ${plural(errors, 'error', 'errors')}, ${plural(warnings, 'warning', 'warnings')}`;
}

/**
 * The renders `check --update` writes no baseline from: those whose page had a runtime error,
 * each with why; none when the run's runtime gate is `off`.
 * @param {readonly { id?: string, png?: string | null, runtime?: RuntimeSignals }[]} results
 * @param {string} gate the runtime gate's setting for this run (`enforce`, `warn` or `off`)
 * @returns {{ id: string, why: string }[]}
 */
export function runtimeRefused(results, gate) {
  if (gate === 'off') return [];
  return results
    .filter((r) => r.png && r.id && runtimeCounts(r.runtime).errors > 0)
    .map((r) => ({
      id: /** @type {string} */ (r.id),
      why: `runtime error: ${r.runtime?.errors[0]?.message ?? 'error'}`,
    }));
}
