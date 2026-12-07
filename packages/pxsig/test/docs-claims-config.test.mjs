/**
 * docs-claims-config.test.mjs — one default per config key, wherever it is written: DEFAULTS
 * (src/lib/workspace/layers.mjs), DEFAULT_INTEGRITY (src/lib/integrity/context.mjs, the
 * `integrity.*` keys), TEXT_TOLERANCES (src/lib/text/config.mjs, `text.movePx`, `edgePx`,
 * `noisePx`), the schemas' `default` (schema/project.json, workspace.json), src/help/settings.json's
 * `default` (what `pxsig help <key>` prints) and the Default column of docs/configuration.md's key
 * tables. The defaults the enforcement and react code apply in place are not read.
 *
 * Each source gives a value or prose:
 *   - DEFAULTS and a schema: the JSON value.
 *   - settings.json: its string, a trailing " (…)" note left off, parsed as JSON; otherwise prose
 *     (`package name`, `enforce`).
 *   - docs/configuration.md: a cell that is one code span is its JSON (`` `"src"` ``, `` `24` ``),
 *     or the span's text as a string (`` `enforce` ``); a cell of other text is prose, unless the
 *     row's Meaning says "Default `a`, `b`." (then the list of strings).
 * Two values agree when they are deep-equal; prose agrees with null (the key is unset and the
 * prose says what that means: `defaultMode` "the first key of modes") and with a string equal to
 * it (settings.json's `enforce`); two prose texts are not compared.
 *
 * A table row's key is its backticked name, the parts joined by "." (`gates`: `a11y`), under the
 * section heading's key when the heading is one (### `gate` → `gate.threshold`); it must be a key
 * settings.json, one of the code's defaults or a schema has.
 *
 *   node --test packages/pxsig/test/docs-claims-config.test.mjs
 */
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { test } from 'node:test';
import { helpSource } from '../src/help.mjs';
import { DEFAULT_INTEGRITY } from '../src/lib/integrity/context.mjs';
import { TEXT_TOLERANCES } from '../src/lib/text/config.mjs';
import { DEFAULTS } from '../src/lib/workspace/layers.mjs';
import { assertClean, pkg, read, repo } from './docs-claims.mjs';
/** @import { Exception, Problem } from './docs-claims.mjs' */
/** @typedef {{ v: unknown } | { p: string }} Said a value, or prose */
/** @typedef {{ properties?: Record<string, Schema>, $ref?: string, $defs?: Record<string, Schema>, default?: unknown }} Schema */

/** @type {Exception[]} */
const EXCEPTIONS = [];

/** @param {string} s @returns {Said} */
function parse(s) {
  try {
    return { v: JSON.parse(s) };
  } catch {
    return { p: s };
  }
}

/** @param {Said} a @param {Said} b */
function agree(a, b) {
  if ('v' in a && 'v' in b) return isDeepStrictEqual(a.v, b.v);
  if ('p' in a && 'p' in b) return true;
  const p = 'p' in a ? a.p : 'p' in b ? b.p : '';
  const v = 'v' in a ? a.v : 'v' in b ? b.v : undefined;
  return v === null || v === p;
}
/** @param {Said} s */
const show = (s) => ('v' in s ? JSON.stringify(s.v) : `"${s.p}" (prose)`);

/** A key's node in a schema, following its own `$defs`. @param {Schema} root @param {string} key */
function schemaNode(root, key) {
  /** @param {Schema | undefined} n */
  const deref = (n) => (n?.$ref?.startsWith('#/$defs/') ? root.$defs?.[n.$ref.slice(8)] : n);
  /** @type {Schema | undefined} */
  let n = root;
  for (const k of key.split('.')) n = deref(n)?.properties?.[k];
  return n && 'default' in n ? n : deref(n);
}

/**
 * What the code says a key's default is. A key documented under its parent's setting
 * (`gate.color.deltaE`, help.test.mjs) is that member of the parent's default.
 * @param {string} key
 * @returns {Record<string, Said>}
 */
function codeDefaults(key) {
  const parent = key.slice(0, key.lastIndexOf('.'));
  if (!helpSource().settings[key] && parent && helpSource().settings[parent]) {
    const last = key.slice(parent.length + 1);
    /** @type {Record<string, Said>} */
    const out = {};
    for (const [src, x] of Object.entries(codeDefaults(parent)))
      if ('v' in x && x.v && typeof x.v === 'object' && last in x.v)
        out[src] = { v: /** @type {Record<string, unknown>} */ (x.v)[last] };
    return out;
  }
  /** @type {Record<string, Said>} */
  const out = {};
  /** @type {unknown} */
  let d = DEFAULTS;
  for (const k of key.split('.'))
    d =
      d && typeof d === 'object' && k in d
        ? /** @type {Record<string, unknown>} */ (d)[k]
        : undefined;
  if (d !== undefined) out.DEFAULTS = { v: d };
  const [head, rest] = [key.slice(0, key.indexOf('.')), key.slice(key.indexOf('.') + 1)];
  if (head === 'integrity' && Object.hasOwn(DEFAULT_INTEGRITY, rest))
    out.DEFAULT_INTEGRITY = {
      v: /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (DEFAULT_INTEGRITY))[rest],
    };
  if (head === 'text' && Object.hasOwn(TEXT_TOLERANCES, rest))
    out.TEXT_TOLERANCES = { v: /** @type {Record<string, unknown>} */ (TEXT_TOLERANCES)[rest] };
  for (const f of ['project', 'workspace']) {
    const n = schemaNode(JSON.parse(read(pkg, 'schema', `${f}.json`)), key);
    if (n && 'default' in n) out[`schema/${f}.json`] = { v: n.default };
  }
  const s = /** @type {{ default?: string }} */ (helpSource().settings[key]);
  if (s?.default !== undefined) out['settings.json'] = parse(s.default.replace(/ \(.*\)$/, ''));
  return out;
}

/**
 * docs/configuration.md's Key/Default rows: the key, what the cell says, the line.
 * @param {string} md
 */
function docRows(md) {
  const settings = helpSource().settings;
  /** @type {{ key: string, said: Said, line: number, text: string }[]} */
  const rows = [];
  let prefix = '';
  /** @type {string[] | null} */
  let head = null;
  md.split('\n').forEach((l, i) => {
    const h = l.match(/^#+ (.*)$/);
    if (h) {
      const k = h[1].match(/^`([\w.]+)`$/)?.[1];
      prefix =
        k && (settings[k] || Object.keys(settings).some((s) => s.startsWith(`${k}.`))) ? k : '';
    }
    if (!l.startsWith('|')) return void (head = null);
    const cells = l
      .slice(1, -1)
      .split(/(?<!\\)\|/)
      .map((c) => c.trim());
    if (!head) return void (head = cells);
    const [ki, di, mi] = ['Key', 'Default', 'Meaning'].map((c) =>
      /** @type {string[]} */ (head).indexOf(c)
    );
    if (ki < 0 || di < 0 || /^-+$/.test(cells[0])) return;
    const name = [...cells[ki].matchAll(/`([\w.]+)`/g)].map((m) => m[1]).join('.');
    const key = prefix && !name.startsWith(`${prefix}.`) ? `${prefix}.${name}` : name;
    const cell = cells[di];
    if (/^see\b/.test(cell)) return;
    const code = cell.match(/^`([^`]+)`$/)?.[1];
    const list = mi >= 0 ? cells[mi].match(/Default:? ((?:`[^`]+`(?:, )?)+)\./)?.[1] : undefined;
    /** @type {Said} */
    const said =
      code !== undefined
        ? 'v' in parse(code)
          ? parse(code)
          : /^[\w.-]+$/.test(code)
            ? { v: code }
            : { p: code }
        : list && list.includes(',')
          ? { v: [...list.matchAll(/`([^`]+)`/g)].map((m) => m[1]) }
          : { p: cell };
    rows.push({ key, said, line: i + 1, text: `\`${name}\`: ${cell}` });
  });
  return rows;
}

test('every key: DEFAULTS, the schemas and settings.json state one default', () => {
  /** @type {string[]} */
  const bad = [];
  for (const key of Object.keys(helpSource().settings)) {
    const all = Object.entries(codeDefaults(key));
    for (const [a, x] of all)
      for (const [b, y] of all)
        if (a < b && !agree(x, y)) bad.push(`${key}: ${a} ${show(x)}, ${b} ${show(y)}`);
  }
  assert.deepEqual(bad, []);
});

/**
 * The rows of a configuration page whose key is no setting or whose default disagrees with the code.
 * @param {string} md
 * @param {string} [file]
 * @returns {Problem[]}
 */
export function configProblems(md, file = 'docs/configuration.md') {
  const settings = helpSource().settings;
  /** @type {Problem[]} */
  const out = [];
  for (const { key, said, line, text } of docRows(md)) {
    if (!settings[key] && !Object.keys(codeDefaults(key)).length) {
      out.push({ file, line, text, what: `"${key}" is not a setting` });
      continue;
    }
    for (const [src, x] of Object.entries(codeDefaults(key)))
      if (!agree(said, x)) out.push({ file, line, text, what: `${key}: ${src} says ${show(x)}` });
  }
  return out;
}

test("docs/configuration.md's Default column names real keys and agrees with the code", () => {
  const md = read(repo, 'docs', 'configuration.md');
  const rows = docRows(md);
  assert.ok(rows.length > 80, `read the key tables (${rows.length} rows)`);
  assertClean(configProblems(md), EXCEPTIONS);
});

test('the check finds a wrong default and a key that is no setting', () => {
  const md = [
    '| Key | Default | Meaning |',
    '| --- | --- | --- |',
    '| `srcRoot` | `"lib"` | Where the stories are. |',
    '| `noSuchKey` | `1` | Nothing. |',
    '| `srcRoot` | `"src"` | Right. |',
  ].join('\n');
  assert.deepEqual(
    // One problem per source that disagrees (DEFAULTS, the schema, settings.json): one per line here.
    [...new Set(configProblems(md, 'x.md').map((p) => `${p.line} ${p.what.split(':')[0]}`))],
    ['3 srcRoot', '4 "noSuchKey" is not a setting']
  );
});

test('the integrity and text defaults are read from their code', () => {
  assert.deepEqual(codeDefaults('integrity.maxTracedFiles').DEFAULT_INTEGRITY, { v: 400 });
  assert.deepEqual(codeDefaults('text.movePx').TEXT_TOLERANCES, { v: 0.5 });
  assert.ok(
    docRows(read(repo, 'docs', 'configuration.md')).some(
      (r) => r.key === 'integrity.maxTracedFiles'
    )
  );
});

test('the comparison', () => {
  assert.ok(agree({ v: null }, { p: 'the first key of modes' }));
  assert.ok(agree({ p: 'enforce' }, { v: 'enforce' }));
  assert.ok(!agree({ p: 'stories, tests' }, { v: ['a'] }));
  assert.ok(!agree({ v: 24 }, { v: 32 }));
  assert.ok(agree({ v: { a: [1] } }, { v: { a: [1] } }));
});
