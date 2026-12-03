/**
 * term.mjs — one output layer for every pxsig CLI, readable by people and by agents.
 *
 * Commands build a document out of blocks (heading, kv, table, list, note, next, text) and hand it to
 * `emit()`, which renders it for whoever is reading:
 *
 *   pretty  a terminal: colour, symbols, aligned tables, clickable ids (OSC 8), a spinner on stderr,
 *           inline images in iTerm2 / WezTerm.
 *   plain   anything else (CI, a pipe, an assistant even in a real terminal): Markdown.
 *           No ANSI, no carriage-return redraws, nothing that reads as noise in a transcript;
 *           tables are GFM, image paths are relative to the current folder (never absolute: it
 *           names the user) so the agent can open them, and a "Next" section names the exact
 *           commands to run.
 *   json    the command's data as one JSON document on stdout (logs stay on stderr).
 *
 * Choice: --json / --plain / --pretty, else PXSIG_FORMAT, else pretty only on a TTY that is not
 * CI or an assistant (lib/agents.mjs). Colour follows NO_COLOR / FORCE_COLOR.
 */
import { pathToFileURL } from 'node:url';
import { describeAgent, detectAgent } from './agents.mjs';

/** @import { Flags } from '../types.js' */
/** @import { Block, Cell, Format, ImageItem, Painter, Progress, Style, StyledCell, TerminalOptions } from '../types/t2.js' */

const env = process.env;

/**
 * A person at a real terminal: stdin and stdout are TTYs and nothing says CI or an assistant
 * (lib/agents.mjs). Baseline writes in bulk require this. A TTY alone says nothing about who types:
 * several assistants run commands in a real terminal, so the markers are checked too.
 * @param {TerminalOptions} [options]
 */
export const humanAtTerminal = ({
  e = env,
  stdin = process.stdin.isTTY,
  stdout = process.stdout.isTTY,
} = {}) => Boolean(stdin && stdout && !e.CI && !detectAgent(e));

/**
 * Why `humanAtTerminal()` is false, for a refusal: "refused under copilot (AI_AGENT=…)", "refused
 * in CI (CI is set)", "refused: output is piped" or "refused: input is not a terminal". Null when it
 * is true.
 * @param {TerminalOptions} [options]
 */
export function whyNotPerson({
  e = env,
  stdin = process.stdin.isTTY,
  stdout = process.stdout.isTTY,
} = {}) {
  const a = detectAgent(e);
  if (a) return `refused under ${describeAgent(a)}`;
  if (e.CI) return 'refused in CI (CI is set)';
  if (!stdout) return 'refused: output is piped';
  if (!stdin) return 'refused: input is not a terminal';
  return null;
}

/**
 * Ask a question on the terminal; resolves with the typed line.
 * @param {string} question
 */
export async function ask(question) {
  const { createInterface } = await import('node:readline/promises');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

/**
 * @param {Flags} [flags]
 * @param {{ e?: NodeJS.ProcessEnv, tty?: boolean }} [options]
 * @returns {Format}
 */
export function pickFormat(flags = {}, { e = env, tty = process.stdout.isTTY } = {}) {
  if (flags.json) return 'json';
  if (flags.plain || flags.markdown) return 'plain';
  if (flags.pretty) return 'pretty';
  const f = e.PXSIG_FORMAT;
  if (f === 'json' || f === 'plain' || f === 'pretty') return f;
  return tty && !e.CI && !detectAgent(e) ? 'pretty' : 'plain';
}

/** @param {string} format */
const colorOn = (format) => format === 'pretty' && !('NO_COLOR' in env) && env.FORCE_COLOR !== '0';

// --- styling ------------------------------------------------------------------------------------

/** @type {Record<Style, [number, number]>} */
const SGR = {
  bold: [1, 22],
  dim: [2, 22],
  red: [31, 39],
  green: [32, 39],
  yellow: [33, 39],
  blue: [34, 39],
  magenta: [35, 39],
  cyan: [36, 39],
  gray: [90, 39],
};
/**
 * @param {string} format
 * @returns {Painter}
 */
export function painter(format) {
  const on = colorOn(format);
  const p = /** @type {Painter} */ ({}); // filled below: every style, then link
  for (const [k, [a, b]] of Object.entries(SGR))
    p[/** @type {Style} */ (k)] = (/** @type {string | number} */ s) =>
      on ? `\x1b[${a}m${s}\x1b[${b}m` : String(s);
  // OSC 8 hyperlink: terminals that support it make the text clickable; others print the text.
  p.link = (/** @type {string | number} */ text, /** @type {string | null | undefined} */ url) =>
    on && url ? `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\` : String(text);
  return p;
}

/** Entry states, with the colour and symbol a person scans for. */
/** @type {Record<string, { sym: string, color: Style }>} */
export const STATES = {
  pass: { sym: '✓', color: 'green' },
  drift: { sym: '≈', color: 'green' },
  approved: { sym: '✓', color: 'cyan' },
  changed: { sym: '◆', color: 'yellow' },
  new: { sym: '+', color: 'blue' },
  flaky: { sym: '~', color: 'magenta' },
  rejected: { sym: '✗', color: 'red' },
  error: { sym: '✗', color: 'red' },
  skipped: { sym: '·', color: 'gray' },
};

// oxlint-disable-next-line no-control-regex -- matching ANSI escapes is the point
const ANSI_RE = /\x1b\[[0-9;]*m|\x1b\]8;;[^\x1b]*\x1b\\/g;
/** @param {unknown} s */
const width = (s) => Array.from(String(s).replace(ANSI_RE, '')).length;
/**
 * @param {string} s
 * @param {number} n
 */
const pad = (s, n, right = false) => {
  const fill = ' '.repeat(Math.max(0, n - width(s)));
  return right ? fill + s : s + fill;
};
/** @param {string} s */
// A backslash is escaped too: `a\|b` must not end as `a\\|b`, where the pipe splits the cell.
const mdCell = (s) =>
  String(s ?? '')
    .replace(/[\\|]/g, '\\$&')
    .replace(/\r?\n/g, ' ');

// --- blocks -------------------------------------------------------------------------------------

/**
 * Blocks:
 *   { h: 'Title', sub?: 'muted text' }
 *   { kv: [[label, value], ...] }
 *   { table: { cols: [{ key, label, right? }], rows: [{...}], more?: n } }
 *   { list: [text, ...] }
 *   { note: text, tone?: 'ok' | 'warn' | 'bad' }
 *   { next: [[command, why], ...] }
 *   { images: [{ label, path }] }
 * Cell values may be { text, color?, url? } for styled cells.
 * @param {Block[]} blocks
 * @param {Painter} p
 */
function renderPretty(blocks, p) {
  /** @type {string[]} */
  const out = [];
  /**
   * @param {Cell} v
   * @returns {string}
   */
  const cell = (v) => {
    if (Array.isArray(v)) return v.map(cell).join('   ');
    if (v && typeof v === 'object') {
      const t = v.url ? p.link(v.text, v.url) : String(v.text);
      // A cell's colour names one of the styles; any other name prints the text without colour.
      return v.color && Object.hasOwn(SGR, v.color) ? p[/** @type {Style} */ (v.color)](t) : t;
    }
    return String(v ?? '');
  };
  /** @type {Partial<Record<string, (s: string) => string>>} */
  const tone = { ok: p.green, warn: p.yellow, bad: p.red };
  for (const b of blocks) {
    if (b.h) out.push('', `${p.bold(b.h)}${b.sub ? `  ${p.gray(b.sub)}` : ''}`);
    else if (b.kv) {
      const w = Math.max(...b.kv.map(([k]) => width(k)));
      // A kv row is `[label, value]`.
      for (const [k, v] of /** @type {[string, Cell][]} */ (b.kv))
        out.push(`  ${p.gray(pad(k, w))}  ${cell(v)}`);
    } else if (b.table) {
      const { cols, rows, more } = b.table;
      if (!rows.length) continue;
      const cells = rows.map((r) => cols.map((c) => cell(r[c.key])));
      const w = cols.map((c, i) => Math.max(width(c.label), ...cells.map((r) => width(r[i]))));
      out.push('  ' + cols.map((c, i) => p.gray(pad(c.label, w[i], c.right))).join('  '));
      for (const r of cells)
        out.push(
          '  ' +
            r
              .map((v, i) => pad(v, w[i], cols[i].right))
              .join('  ')
              .trimEnd()
        );
      if (more)
        out.push(p.gray(`  … ${more} more${b.table.moreHint ? ` (${b.table.moreHint})` : ''}`));
    } else if (b.list) for (const t of b.list) out.push(`  ${p.gray('•')} ${cell(t)}`);
    // A block without a tone indexes `tone` with undefined: no entry, so gray.
    else if (b.note) out.push(`  ${(tone[/** @type {string} */ (b.tone)] ?? p.gray)(b.note)}`);
    else if (b.next?.length) {
      out.push('', p.bold(b.title ?? 'Next'));
      const w = Math.max(...b.next.map(([c]) => width(c)));
      for (const [c, why] of b.next) out.push(`  ${p.cyan(pad(c, w))}  ${p.gray(why)}`);
    } else if (b.images) for (const im of b.images) out.push(...inlineImage(im, p));
    else if (b.text) out.push('', ...b.text.trimEnd().split('\n'));
  }
  return out.join('\n').replace(/^\n/, '') + '\n';
}

/** @param {Block[]} blocks */
function renderMarkdown(blocks) {
  /** @type {string[]} */
  const out = [];
  /**
   * @param {Cell} v
   * @returns {string}
   */
  const cell = (v) => {
    if (Array.isArray(v)) return v.map(cell).join(' · ');
    if (v && typeof v === 'object')
      return v.url && !v.noLinkInPlain ? `[${v.text}](${v.url})` : String(v.text);
    return String(v ?? '');
  };
  let first = true;
  for (const b of blocks) {
    if (b.h) {
      out.push(`${first ? '##' : '###'} ${b.h}${b.sub ? ` — ${b.sub}` : ''}`, '');
      first = false;
    } else if (b.kv) {
      // A kv row is `[label, value]`.
      for (const [k, v] of /** @type {[string, Cell][]} */ (b.kv))
        out.push(`- **${k}:** ${cell(v)}`);
      out.push('');
    } else if (b.table) {
      const { cols, rows, more } = b.table;
      if (!rows.length) continue;
      out.push(`| ${cols.map((c) => c.label).join(' | ')} |`);
      out.push(`|${cols.map((c) => (c.right ? ' ---: ' : ' --- ')).join('|')}|`);
      for (const r of rows) out.push(`| ${cols.map((c) => mdCell(cell(r[c.key]))).join(' | ')} |`);
      if (more) out.push('', `_…${more} more${b.table.moreHint ? ` (${b.table.moreHint})` : ''}._`);
      out.push('');
    } else if (b.list) {
      for (const t of b.list) out.push(`- ${cell(t)}`);
      out.push('');
    } else if (b.note) out.push(b.tone === 'bad' ? `**${b.note}**` : b.note, '');
    else if (b.next?.length) {
      out.push(`**${b.title ?? 'Next'}**`, '');
      for (const [c, why] of b.next) out.push(`- \`${c}\` — ${why}`);
      out.push('');
    } else if (b.images) {
      // Relative to the current folder: an agent can open the PNG with its file/image tool.
      for (const im of b.images)
        out.push(`- ${im.label}: ${im.path}${im.missing ? ' (missing)' : ''}`);
      out.push('');
    } else if (b.text) out.push(b.text.trimEnd(), '');
  }
  return out.join('\n').trimEnd() + '\n';
}

/**
 * iTerm2 inline images (also WezTerm); elsewhere a clickable file path.
 * @param {ImageItem} image
 * @param {Painter} p
 */
function inlineImage({ label, path, data, missing }, p) {
  const prog = env.TERM_PROGRAM ?? '';
  const inline =
    colorOn('pretty') &&
    data &&
    (prog === 'iTerm.app' || prog === 'WezTerm' || env.LC_TERMINAL === 'iTerm2');
  const head = `  ${p.gray(label)}  ${missing ? p.red('missing') : p.link(path, pathToFileURL(path).href)}`;
  if (!inline) return [head];
  return [
    head,
    `  \x1b]1337;File=inline=1;height=12;preserveAspectRatio=1:${data.toString('base64')}\x07`,
  ];
}

/**
 * Print a document. `data` is what --json prints.
 * @param {string} format
 * @param {Block[]} blocks
 * @param {unknown} [data]
 */
export function emit(format, blocks, data) {
  if (format === 'json') process.stdout.write(JSON.stringify(data ?? blocks, null, 2) + '\n');
  else if (format === 'pretty') process.stdout.write(renderPretty(blocks, painter(format)));
  else process.stdout.write(renderMarkdown(blocks));
}

/** The spinner's frames. */
const FRAMES = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';

/**
 * A bar `width` cells wide, `done` of `total` filled: `████████░░░░`.
 * @param {number} done
 * @param {number} total
 */
export function meter(done, total, width = 20) {
  const n = total > 0 ? Math.round((Math.max(0, Math.min(done, total)) / total) * width) : 0;
  return '█'.repeat(n) + '░'.repeat(width - n);
}

/**
 * A counted step's text while it runs: its label, a bar, the count and what it is on
 * (`Rendering       ████████░░░░  24/40  shell.top-bar 3 · light`).
 * @param {string} label
 * @param {number} done
 * @param {number} total
 * @param {string} [detail]
 */
export const countText = (label, done, total, detail) =>
  `${pad(label, 14)} ${meter(done, total)}  ${pad(`${done}/${total}`, 2 * String(total).length + 1, true)}${detail ? `  ${detail}` : ''}`;

/**
 * One step's line: `<sym> <text> <time>`. With `column`, the text is padded to that width and the
 * time right-aligned after it, so the times of consecutive steps line up; a text that would wrap a
 * terminal `cols` wide is cut with `…`, and the line kept a cell short of the edge (a wrapped
 * line cannot be redrawn in place). `paint` styles
 * the time (the text stays unstyled, so it can be measured and cut).
 * @param {string} sym
 * @param {string} text
 * @param {string} time
 * @param {{ column?: number, cols?: number, paint?: (s: string) => string }} [options]
 */
export function stepLine(sym, text, time, { column = 0, cols = 0, paint = String } = {}) {
  if (!column) return `${sym} ${text} ${paint(time)}`;
  const t = pad(time, 7, true);
  const room = cols ? cols - width(t) - 4 : Infinity;
  const cut =
    width(text) > room
      ? `${Array.from(text)
          .slice(0, room - 1)
          .join('')}…`
      : text;
  return `${sym} ${pad(cut, Math.min(column, room))} ${paint(t)}`;
}

/**
 * A step's time: `12.3 s` under a minute, `6:31` from there on.
 * @param {number} ms
 */
export function elapsed(ms) {
  const s = Math.max(0, ms) / 1000;
  if (s < 59.95) return `${s.toFixed(1)} s`;
  const r = Math.round(s);
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
}

/**
 * A spinner on stderr in pretty mode; in plain / json mode one line at start and one at the end.
 * `column`: the steps' lines are laid out by `stepLine` with that text width. `count()` shows a
 * bar and a count (`countText`); `log()` prints a line to stdout above the spinner.
 * @param {string} format
 * @param {string} label
 * @param {{ column?: number }} [options]
 * @returns {Progress}
 */
export function progress(format, label, { column = 0 } = {}) {
  const p = painter(format);
  const t0 = Date.now();
  const secs = () => elapsed(Date.now() - t0);
  const print = (/** @type {string} */ line) => process.stdout.write(`${line}\n`);
  if (format !== 'pretty' || !process.stderr.isTTY) {
    if (format === 'plain') process.stderr.write(`${label}…\n`);
    return {
      update() {},
      count() {},
      log: print,
      done: (/** @type {string | null | undefined} */ msg, ok = true) =>
        format === 'plain' &&
        process.stderr.write(`${msg ?? label}${ok ? '' : ': failed'} (${secs()})\n`),
    };
  }
  let i = 0;
  let text = label;
  /**
   * @param {string} sym
   * @param {string} t
   */
  const line = (sym, t) =>
    `\r\x1b[2K${stepLine(sym, t, secs(), { column, cols: process.stderr.columns, paint: p.gray })}`;
  const draw = () => process.stderr.write(line(p.cyan(FRAMES[i++ % FRAMES.length]), text));
  const timer = setInterval(draw, 80);
  draw();
  return {
    update: (/** @type {string} */ t) => (text = t),
    count: (
      /** @type {number} */ done,
      /** @type {number} */ total,
      /** @type {string | undefined} */ detail
    ) => {
      text = countText(label, done, total, detail);
    },
    log: (/** @type {string} */ m) => {
      process.stderr.write('\r\x1b[2K');
      print(m);
      draw();
    },
    done: (/** @type {string | null | undefined} */ msg, ok = true) => {
      clearInterval(timer);
      process.stderr.write(`${line(ok ? p.green('✓') : p.red('✗'), msg ?? label)}\n`);
    },
  };
}

/**
 * A state cell: symbol + name, coloured in pretty mode, plain words in Markdown.
 * @param {string} st
 * @returns {StyledCell}
 */
export const stateCell = (st) => ({
  text: `${STATES[st]?.sym ?? '?'} ${st}`,
  color: STATES[st]?.color,
});
