// Values the dashboard and the server both hold, each in its own language: the dashboard's
// TypeScript cannot import the server's modules (nor the server the dashboard's, whose source is
// copied elsewhere in the package), so this test reads the dashboard's literals and holds them
// equal to the server's exports. Masks are a security control: a mismatch here is a bug on one
// side, never a reason to edit this test.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { NEEDS_LINK_CODE } from '../src/lib/guard.mjs';
import { blockedCodes, blockedWords, LARGE_SHARE } from '../src/lib/mask-words.mjs';
import { NOTE_MAX } from '../src/lib/rejections.mjs';

const dashboard = (/** @type {string} */ path) =>
  readFileSync(new URL(`../../dashboard/src/${path}`, import.meta.url), 'utf8');

/**
 * The literal of `export const <name> = <literal>;` in a dashboard source.
 * @param {string} source
 * @param {string} name
 */
const literal = (source, name) => {
  const m = source.match(new RegExp(`^export const ${name} = ([^;\\n]+);$`, 'm'));
  assert.ok(m, `${name} is declared as one literal`);
  return m[1].trim();
};

test("a rejection note's limit: the reject row's and the server's", () => {
  assert.equal(Number(literal(dashboard('inspector/RejectNote.tsx'), 'NOTE_MAX')), NOTE_MAX);
});

test("the Large mask share: the inspector's and the server's words", () => {
  assert.equal(Number(literal(dashboard('inspector/masks.ts'), 'LARGE_SHARE')), LARGE_SHARE);
});

test('the causes masks block an approval with: the same codes, in the same order, the same words', () => {
  const src = dashboard('inspector/blocked-causes.ts');
  const list = src.match(/^export const CAUSES = \[([^\]]*)\] as const;$/m);
  assert.ok(list, 'blocked-causes.ts declares CAUSES as one array');
  const codes = [...list[1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
  assert.deepEqual(codes, blockedCodes);
  const words = src.match(/^export const WORDS: [^=\n]+ = \{\n((?:  [a-z]+: '[^'\n]*',\n)+)\};$/m);
  assert.ok(words, 'blocked-causes.ts declares WORDS as one object, a code per line');
  assert.deepEqual(
    Object.fromEntries(
      [...words[1].matchAll(/^  ([a-z]+): '([^'\n]*)',$/gm)].map((m) => [m[1], m[2]])
    ),
    blockedWords
  );
});

test("the code of a decision made without the dashboard link: the page's and the server's", () => {
  assert.equal(literal(dashboard('link.ts'), 'NEEDS_LINK_CODE'), `'${NEEDS_LINK_CODE}'`);
});
