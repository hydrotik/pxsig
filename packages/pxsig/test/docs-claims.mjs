/**
 * docs-claims.mjs — what the docs-claims-*.test.mjs files share: the public Markdown pages and the
 * code in them (inline spans and fenced blocks), each with its file and line.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const pkg = join(dirname(fileURLToPath(import.meta.url)), '..');
export const repo = join(pkg, '..', '..');
/** @param {...string} p */
export const read = (...p) => readFileSync(join(...p), 'utf8').replace(/\r\n/g, '\n');

/** @param {string} d @returns {string[]} */
const mdUnder = (d) =>
  existsSync(d)
    ? readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? mdUnder(join(d, e.name)) : e.name.endsWith('.md') ? [join(d, e.name)] : []
      )
    : [];

/**
 * The public pages, repository-relative and sorted: the top-level guides, docs/, each package's
 * README and the unreleased changelog fragments. CHANGELOG.md is history and is left out.
 * @returns {{ file: string, md: string }[]}
 */
export function publicDocs() {
  const top = ['README.md', 'QUICKSTART.md', 'CONTRIBUTING.md', 'SECURITY.md'].map((f) =>
    join(repo, f)
  );
  const readmes = readdirSync(join(repo, 'packages')).map((p) =>
    join(repo, 'packages', p, 'README.md')
  );
  const frags = readdirSync(join(repo, 'changelog.d'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => join(repo, 'changelog.d', f));
  return [...top, ...mdUnder(join(repo, 'docs')), ...readmes, ...frags]
    .filter((f) => existsSync(f))
    .map((f) => ({ file: relative(repo, f).split('\\').join('/'), md: read(f) }))
    .sort((a, b) => a.file.localeCompare(b.file));
}

/** @typedef {{ code: string, line: number, block: boolean, lang: string }} Code */

/**
 * The code on a page: each line of a fenced block (a line ending in `\` joined to the next), with
 * the block's language, and each inline span, with its 1-based line.
 * @param {string} md
 * @returns {Code[]}
 */
export function codeOf(md) {
  /** @type {Code[]} */
  const out = [];
  let lang = '';
  const lines = md.split('\n');
  /** @type {string | null} */
  let fence = null;
  let carry = '';
  let carryLine = 0;
  lines.forEach((l, i) => {
    const f = l.match(/^\s*(```+|~~~+)/);
    if (fence) {
      if (f && l.trim().startsWith(fence)) {
        fence = null;
        return;
      }
      if (!carry) carryLine = i + 1;
      if (l.endsWith('\\')) {
        carry += l.slice(0, -1) + ' ';
        return;
      }
      out.push({ code: carry + l, line: carryLine, block: true, lang });
      carry = '';
      return;
    }
    if (f) {
      fence = f[1];
      lang = l.trim().slice(f[1].length).trim().split(/\s/)[0];
      return;
    }
    for (const m of l.matchAll(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g))
      out.push({ code: m[2].trim(), line: i + 1, block: false, lang: '' });
  });
  return out;
}

/** `file:line` for a message. @param {string} file @param {number} line */
export const at = (file, line) => `${file}:${line}`;

/**
 * A clap attribute and the field it marks: `#[arg(…)]` or `#[command(…)]`, any `///` doc lines,
 * then `[pub[(…)] ]name: [Box<]Type`. Each doc line is taken up to and with its line break, so
 * a run of `///` can be split only one way (no backtracking blow-up on `#[arg()]//////…`).
 */
export const ARG_FIELD =
  /#\[(arg|command)\((.*)\)\]\s*(?:\/\/\/[^\n]*\n\s*)*(?:pub(?:\([^)]*\))? )?(\w+): (?:Box<)?(\w+)/g;

/**
 * The engine's commands (kebab-case clap variants of `enum Cmd`), each with its `--long` flags,
 * a `#[command(flatten)]` struct's included.
 * @returns {Map<string, Set<string>>}
 */
export function engineCommands() {
  const dir = join(repo, 'crates', 'pxsig-cli', 'src');
  const rs = read(dir, 'main.rs');
  // A flattened struct may live in any of the crate's files (GateArgs is in gate.rs).
  const all = readdirSync(dir)
    .filter((f) => f.endsWith('.rs'))
    .map((f) => read(dir, f))
    .join('\n');
  /** @param {string} body */
  const longs = (body) => {
    const out = new Set(['threads']); // `-j, --threads` is global (struct Cli).
    for (const m of body.matchAll(ARG_FIELD)) {
      if (m[1] === 'arg' && /\blong\b/.test(m[2])) out.add(m[3].replace(/_/g, '-'));
      if (m[1] === 'command' && m[2] === 'flatten') {
        const s = all.match(new RegExp(`struct ${m[4]} \\{([\\s\\S]*?)\\n\\}`));
        if (s) for (const f of longs(s[1])) out.add(f);
      }
    }
    return out;
  };
  const cmd = /** @type {RegExpMatchArray} */ (rs.match(/\nenum Cmd \{([\s\S]*?)\n\}/))[1];
  /** @type {Map<string, Set<string>>} */
  const out = new Map();
  for (const m of cmd.matchAll(/^ {4}([A-Z]\w*)(?: \{([\s\S]*?)^ {4}\})?,?$/gm))
    out.set(m[1].replace(/(?<=[a-z])([A-Z])/g, '-$1').toLowerCase(), longs(m[2] ?? ''));
  return out;
}

const RUNNER = /(?:^|\$ |[;&|(]\s*|\b(?:npx|pnpm|exec|yarn|bunx|dlx|run:)\s+)$/;
const END = new Set(['|', '||', '&&', ';', '>', '2>&1', '→']);

/**
 * Each invocation in a piece of code: the words after `pxsig`, up to a separator or comment.
 * @param {string} code
 * @param {boolean} block
 * @returns {string[][]}
 */
export function invocations(code, block) {
  const text = (block ? code.replace(/(^|\s)#.*$/, '') : code).replace(/\\\|/g, '|');
  /** @type {string[][]} */
  const out = [];
  for (const m of text.matchAll(/\bpxsig\b/g)) {
    const before = text.slice(0, m.index);
    if (!RUNNER.test(before) || /[\w./@-]$/.test(before)) continue;
    const words = [];
    for (const w of text
      .slice((m.index ?? 0) + 5)
      .split(/\s+/)
      .filter(Boolean)) {
      if (END.has(w) || w.startsWith('#')) break;
      words.push(w.replace(/[`)]+$/, ''));
    }
    if (
      words.length &&
      /^(?:[a-z][a-z0-9-]*(?:\|[a-z0-9-]+)*|--[a-z][\w-]*(?:=.*)?)$/.test(words[0])
    )
      out.push(words);
  }
  return out;
}

/**
 * @typedef {{ file: string, line: number, text: string, what: string }} Problem
 * @typedef {{ file: string, text: string, why: string }} Exception a claim a page makes on purpose
 *   although the code does not bear it out (`text` is part of the claim), and why.
 */

/**
 * The problems no exception covers, as lines for a message, and the exceptions no problem used
 * (stale: the page or the code changed, so the exception goes).
 * @param {Problem[]} problems
 * @param {Exception[]} exceptions
 */
export function sift(problems, exceptions) {
  const used = new Set();
  const left = problems.filter((p) => {
    const x = exceptions.find((e) => e.file === p.file && p.text.includes(e.text));
    if (x) used.add(x);
    return !x;
  });
  return {
    left: left.map((p) => `${at(p.file, p.line)}: \`${p.text}\`: ${p.what}`),
    unused: exceptions.filter((e) => !used.has(e)).map((e) => `${e.file}: ${e.text}`),
  };
}

/**
 * Asserts a check found nothing outside its exceptions, and needed every exception.
 * @param {Problem[]} problems
 * @param {Exception[]} exceptions
 */
export function assertClean(problems, exceptions) {
  const { left, unused } = sift(problems, exceptions);
  if (left.length)
    throw new Error(
      `Fix the page (or, when the code is wrong, add an exception with "bug: …"):\n${left.join('\n')}`
    );
  if (unused.length) throw new Error(`Exceptions nothing needs any more:\n${unused.join('\n')}`);
  for (const e of exceptions) if (e.why.length < 10) throw new Error(`${e.file}: give a reason`);
}

/**
 * The prose lines of a page: outside fenced blocks, each inline code span emptied, with the
 * 1-based line.
 * @param {string} md
 * @returns {{ text: string, line: number }[]}
 */
export function proseLines(md) {
  /** @type {{ text: string, line: number }[]} */
  const out = [];
  /** @type {string | null} */
  let fence = null;
  md.split('\n').forEach((l, i) => {
    const f = l.match(/^\s*(```+|~~~+)/);
    if (f && (!fence || l.trim().startsWith(fence))) fence = fence ? null : f[1];
    else if (!fence) out.push({ text: l.replace(/(`+)[^`]*?\1/g, '``'), line: i + 1 });
  });
  return out;
}
