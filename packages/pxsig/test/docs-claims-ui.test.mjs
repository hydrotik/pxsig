/**
 * docs-claims-ui.test.mjs — the dashboard labels the public pages quote, against the copy: a label
 * written **Label** or "Label" next to a UI noun ("the **Unreviewed** tile", "**Approve** and
 * **Reject** buttons", "the panel's **Check story**", "tab **Review**") is a string of the
 * dashboard's packages/dashboard/src/copy/en.json, or of the Storybook panel's
 * packages/storybook-addon/manager.mjs (its labels are string literals there). A copy string's
 * `{placeholders}` are filled, and a label may carry a count: "Changed (3)", "3 changed". A count
 * placeholder (`{count}`, `{total}`, `{shown}`, … NUMERIC) is filled by a number; any other by text
 * that starts and ends with a non-space. A copy string with no word of its own once its
 * placeholders are taken out ("{status} {count}") matches no label: it would match any.
 *
 * Only labels beside a noun are read: bold and quotes elsewhere are emphasis and quotations.
 *
 *   node --test packages/pxsig/test/docs-claims-ui.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertClean, proseLines, publicDocs, read, repo } from './docs-claims.mjs';
/** @import { Exception, Problem } from './docs-claims.mjs' */

/** @type {Exception[]} */
const EXCEPTIONS = [];

/** Pages that walk through another product's screens: their labels are GitHub's, not pxsig's. */
const OTHER_UI = new Set(['docs/github-setup.md']);

const NOUN =
  '(?:button|tile|tab|view|card|link|toggle|menu|banner|column|filter|badge|panel|dialog)s?';
const LABEL = '(?:\\*\\*[^*\\n]{1,60}?\\*\\*|"[^"\\n]{1,60}?")';
const LIST = `${LABEL}(?:(?:,| and| or| /) ${LABEL})*`;
/** A list of labels before a noun, or a noun (the panel's, buttons:) before one. */
const QUOTED = new RegExp(`(?<![\\w*])${LIST}(?:'s)? ${NOUN}\\b|\\b${NOUN}(?:'s|:)? ${LIST}`, 'g');

/** Every string in the copy: en.json's values and the addon panel's string literals. */
function copyStrings() {
  /** @type {string[]} */
  const out = [];
  /** @param {unknown} o */
  const walk = (o) => {
    if (typeof o === 'string') out.push(o);
    else if (o && typeof o === 'object') Object.values(o).forEach(walk);
  };
  walk(JSON.parse(read(repo, 'packages', 'dashboard', 'src', 'copy', 'en.json')));
  const addon = read(repo, 'packages', 'storybook-addon', 'manager.mjs');
  for (const m of addon.matchAll(/'((?:[^'\\\n]|\\.)+)'/g)) out.push(m[1]);
  return out;
}

/**
 * The quoted labels of one line.
 * @param {string} line
 */
export function labelsOf(line) {
  return [...line.matchAll(QUOTED)].flatMap((m) =>
    [...m[0].matchAll(/\*\*([^*]+)\*\*|"([^"]+)"/g)].map((x) => (x[1] ?? x[2]).trim())
  );
}

/** How many labels the pages quote beside a UI noun today (the reader's floor). */
const FLOOR = 6;

/** The copy's placeholders that are filled with a number (en.json: counts, totals, positions). */
const NUMERIC = new Set([
  'count',
  'n',
  'total',
  'shown',
  'done',
  'left',
  'index',
  'page',
  'pages',
  'commits',
  'rendered',
  'renders',
  'detected',
  'changed',
  'clean',
  'eligible',
  'others',
  'every',
  'files',
  'functions',
  'compiled',
  'skipped',
  'optedOut',
  'fixed',
  'cached',
]);

/**
 * Whether a label is one of the copy strings, its placeholders filled and a count allowed.
 * @param {string} label
 * @param {string[]} strings
 */
export function inCopy(label, strings) {
  const bare = label.replace(/ \(\d+\)$/, '').replace(/^\d+ /, '');
  const esc = (/** @type {string} */ s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  /** @param {string} k */
  const fill = (k) => (NUMERIC.has(k) ? '\\d[\\d,.]*' : '\\S(?:.*\\S)?');
  /** @param {string} s */
  const ownWord = (s) => /[A-Za-z]{2,}/.test(s.replace(/\{[^}]+\}/g, ''));
  return strings.some(
    (s) =>
      s === label ||
      s === bare ||
      (s.includes('{') &&
        ownWord(s) &&
        new RegExp(`^${esc(s).replace(/\{([^}]+)\}/g, (_, k) => fill(k))}$`).test(label))
  );
}

test('every dashboard label a public page quotes beside a UI noun is in the copy', () => {
  const strings = copyStrings();
  assert.ok(strings.length > 500, 'read the copy');
  /** @type {Problem[]} */
  const out = [];
  let read = 0;
  for (const { file, md } of publicDocs()) {
    if (OTHER_UI.has(file)) continue;
    // Code is not a label: `**x**` in a span is Markdown shown as code.
    for (const { text, line } of proseLines(md))
      for (const label of labelsOf(text)) {
        read++;
        if (!inCopy(label, strings))
          out.push({ file, line, text: label, what: 'not a string of the copy' });
      }
  }
  // The pages quote this many labels today: fewer read means the reader stopped finding them.
  assert.ok(read >= FLOOR, `read the quoted labels (${read}, at least ${FLOOR})`);
  assertClean(out, EXCEPTIONS);
});

test('the label reader', () => {
  assert.deepEqual(labelsOf('the **Unreviewed** tile and **Approve** and **Reject** buttons'), [
    'Unreviewed',
    'Approve',
    'Reject',
  ]);
  assert.deepEqual(labelsOf("the Storybook panel's **Check story**, or"), ['Check story']);
  assert.deepEqual(labelsOf('**Fix.** Open the link'), []);
  assert.ok(inCopy('Approve 3', ['Approve {n}']));
  assert.ok(inCopy('Changed (3)', ['Changed']));
  assert.ok(!inCopy('Aprove', ['Approve']));
  // Strings that are only placeholders match nothing; the real copy has them.
  const filler = ['{status} {count}', '{name} {value}', '{title}: {count}'];
  assert.ok(!inCopy('Totally Wrong Label', filler));
  assert.ok(!inCopy('Aprove story', filler));
  const strings = copyStrings();
  assert.ok(!inCopy('Totally Wrong Label', strings));
  assert.ok(!inCopy('Aprove story', strings));
  // A count placeholder takes a number, another placeholder text: neither takes a misspelled word.
  assert.ok(!inCopy('Review Storiez', ['Review {count}']));
  assert.ok(inCopy('Review 12', ['Review {count}']));
  assert.ok(!inCopy('Foo of Bar', ['{shown} of {total}']));
  assert.ok(inCopy('3 of 1,200', ['{shown} of {total}']));
  assert.ok(!inCopy('Review Storiez', strings));
  assert.ok(!inCopy('Foo of Bar', strings));
});
