/**
 * docs-claims-mcp.test.mjs — the MCP tools the public pages name, against `tools`
 * (src/tools/index.mjs): docs/mcp.md's Tools table has a row for every tool and no other, each
 * row's Arguments are the tool's inputSchema properties, and the ones it marks required are the
 * schema's `required`; every `pxsig_*` name on any public page is a tool, and the arguments a page
 * gives one in prose (`pxsig_check` with `ids`, `pxsig_check { stories }`) are its own.
 *
 * The Arguments cell: backticked names separated by commas or "or"; a parenthesis after a name is
 * about that name (its values and default) and is not read for names, except "(required)" and
 * "(all N required)" (the last N names); "none" is no arguments.
 *
 *   node --test packages/pxsig/test/docs-claims-mcp.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tools } from '../src/tools/index.mjs';
import { assertClean, publicDocs, read, repo } from './docs-claims.mjs';
/** @import { Exception, Problem } from './docs-claims.mjs' */

/** @type {Exception[]} */
const EXCEPTIONS = [];

/** @type {Map<string, { properties: string[], required: string[] }>} */
const schema = new Map(
  tools.map((t) => {
    const s = /** @type {{ properties?: object, required?: string[] }} */ (t.inputSchema ?? {});
    return [t.name, { properties: Object.keys(s.properties ?? {}), required: s.required ?? [] }];
  })
);

/**
 * An Arguments cell: the names, and the ones it marks required.
 * @param {string} cell
 * @returns {{ names: string[], required: string[] }}
 */
export function argumentsCell(cell) {
  /** @type {string[]} */
  const names = [];
  /** @type {string[]} */
  const required = [];
  let depth = 0;
  let top = '';
  let paren = '';
  /** @param {string} p */
  const close = (p) => {
    const all = p.match(/^all (\w+) required$/);
    if (p === 'required') required.push(names[names.length - 1]);
    else if (all) {
      const n = { two: 2, three: 3, four: 4 }[all[1]] ?? Number(all[1]);
      required.push(...names.slice(-n));
    }
  };
  for (const ch of cell) {
    if (ch === '(' && depth++ === 0) {
      names.push(...[...top.matchAll(/`([a-zA-Z_]\w*)`/g)].map((m) => m[1]));
      top = '';
      paren = '';
      continue;
    }
    if (ch === ')' && --depth === 0) {
      close(paren.trim());
      continue;
    }
    if (depth) paren += ch;
    else top += ch;
  }
  names.push(...[...top.matchAll(/`([a-zA-Z_]\w*)`/g)].map((m) => m[1]));
  return { names, required };
}

/**
 * docs/mcp.md's Tools table: tool → its Arguments cell, with the line.
 * @param {string} md
 */
function toolsTable(md) {
  const lines = md.split('\n');
  const start = lines.indexOf('## Tools');
  assert.ok(start >= 0, 'docs/mcp.md has "## Tools"');
  /** @type {Map<string, { cell: string, line: number }>} */
  const rows = new Map();
  for (let i = start + 1; i < lines.length && !lines[i].startsWith('## '); i++) {
    const m = lines[i].match(/^\| `(pxsig_\w+)` +\| (.*?) +\| /);
    if (m) rows.set(m[1], { cell: m[2], line: i + 1 });
  }
  return rows;
}

/**
 * The Tools table's rows whose tool does not exist, or whose arguments or required ones are not
 * the tool's.
 * @param {string} md
 * @param {string} [file]
 * @returns {Problem[]}
 */
export function tableProblems(md, file = 'docs/mcp.md') {
  /** @type {Problem[]} */
  const out = [];
  for (const [tool, { cell, line }] of toolsTable(md)) {
    const s = schema.get(tool);
    const text = `${tool}: ${cell.trim()}`;
    if (!s) {
      out.push({ file, line, text, what: 'no such tool' });
      continue;
    }
    const doc = cell.trim() === 'none' ? { names: [], required: [] } : argumentsCell(cell);
    for (const n of doc.names)
      if (!s.properties.includes(n)) out.push({ file, line, text, what: `no argument "${n}"` });
    for (const n of s.properties)
      if (!doc.names.includes(n)) out.push({ file, line, text, what: `"${n}" is not documented` });
    if (doc.required.sort().join() !== [...s.required].sort().join())
      out.push({
        file,
        line,
        text,
        what: `required: the schema says [${s.required.join(', ')}], the row [${doc.required.join(', ')}]`,
      });
  }
  return out;
}

/**
 * The pxsig_* names on the pages that are no tool, and arguments given a tool in prose it does not take.
 * @param {{ file: string, md: string }[]} docs
 * @returns {Problem[]}
 */
export function proseProblems(docs) {
  /** @type {Problem[]} */
  const out = [];
  for (const { file, md } of docs)
    md.split('\n').forEach((l, i) => {
      // `pxsig_link_<port>` is a cookie's name pattern (docs/server.md), not a tool.
      for (const m of l.matchAll(/\bpxsig_[a-z0-9_]+\b(?!<)/g))
        if (!schema.has(m[0])) out.push({ file, line: i + 1, text: m[0], what: 'no such tool' });
      const re = /`(pxsig_\w+)(?: \{ ([^}`]*) \})?`(?: with ((?:`[^`]+`(?:,? (?:and |or )?)?)+))?/g;
      for (const m of l.matchAll(re)) {
        const s = schema.get(m[1]);
        if (!s) continue;
        const given = [
          ...(m[2] ?? '').split(',').map((x) => x.trim().split(/[:\s]/)[0]),
          ...[...(m[3] ?? '').matchAll(/`([a-zA-Z_]\w*)(?:[:=][^`]*)?`/g)].map((x) => x[1]),
        ].filter(Boolean);
        for (const a of given)
          if (!s.properties.includes(a))
            out.push({ file, line: i + 1, text: m[0], what: `${m[1]} takes no "${a}"` });
      }
    });
  return out;
}

test("docs/mcp.md's Tools table: a row per tool, each with the tool's arguments and required ones", () => {
  const md = read(repo, 'docs', 'mcp.md');
  assert.deepEqual(
    [...toolsTable(md).keys()].sort(),
    [...schema.keys()].sort(),
    'the table names every tool, and only those'
  );
  assertClean(tableProblems(md), EXCEPTIONS);
});

test('every pxsig_* name on a public page is a tool, and the arguments given it in prose are its own', () => {
  assertClean(proseProblems(publicDocs()), EXCEPTIONS);
});

test('the checks find an unknown tool, argument or required one', () => {
  const md = [
    '## Tools',
    '',
    '| Tool | Arguments | Does |',
    '| --- | --- | --- |',
    '| `pxsig_nope` | none | Nothing. |',
    '| `pxsig_entry` | `project`, `bogus` | Shows one. |',
  ].join('\n');
  const table = tableProblems(md, 'x.md').map((p) => `${p.line} ${p.what}`);
  assert.ok(table.includes('5 no such tool'), table.join('\n'));
  assert.ok(table.includes('6 no argument "bogus"'), table.join('\n'));
  assert.ok(
    table.some((t) => t.startsWith('6 required:')),
    table.join('\n')
  );
  assert.deepEqual(
    proseProblems([{ file: 'x.md', md: 'Call `pxsig_nope`, or `pxsig_entry` with `bogus`.' }]).map(
      (p) => p.what
    ),
    ['no such tool', 'pxsig_entry takes no "bogus"']
  );
});

test('the Arguments cell reader', () => {
  assert.deepEqual(argumentsCell('`project`, `id` (required), `images` (`a`, `b`; default)'), {
    names: ['project', 'id', 'images'],
    required: ['id'],
  });
  assert.deepEqual(
    argumentsCell('`project`, `action` (`x`), `ids`, `confirm` (all three required), `note`'),
    {
      names: ['project', 'action', 'ids', 'confirm', 'note'],
      required: ['action', 'ids', 'confirm'],
    }
  );
  assert.deepEqual(argumentsCell('`project`, `files` or `since`').names, [
    'project',
    'files',
    'since',
  ]);
});
