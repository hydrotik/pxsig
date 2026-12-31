/**
 * flags.test.mjs — lib/flags.mjs, the command-line parser the scripts share: what it returns, and
 * each input it refuses with the message, the usage and exit 2.
 *
 *   node --test scripts/lib/flags.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flags } from './flags.mjs';
import { usageError } from './test-flags.mjs';

const USAGE = 'usage: example [--out <dir>] [--keep] [<file>...]';
const OPTIONS = /** @type {const} */ ({
  out: { type: 'string' },
  keep: { type: 'boolean', default: false },
});
/** @param {string[]} args */
const parse = (args) => flags(args, OPTIONS, USAGE);

test('the values, defaults filled in; positionals when allowed', () => {
  assert.deepEqual({ ...parse(['--out', 'o', '--keep']).values }, { out: 'o', keep: true });
  assert.deepEqual({ ...parse([]).values }, { keep: false });
  assert.deepEqual(flags(['a', '--keep', 'b'], OPTIONS, USAGE, { positionals: true }).positionals, [
    'a',
    'b',
  ]);
});

for (const [what, args, message] of /** @type {[string, string[], RegExp][]} */ ([
  ['a flag without its value', ['--out'], /'--out <value>' argument missing/],
  ['a flag followed by another flag', ['--out', '--keep'], /'--out' argument is ambiguous/],
  ['an empty value', ['--out', ''], /'--out' argument is empty/],
  ['an empty value after =', ['--out='], /'--out' argument is empty/],
  ['an unknown flag', ['--kep'], /Unknown option '--kep'/],
  ['a value given to a boolean', ['--keep=yes'], /'--keep' does not take an argument/],
  ['a positional argument, none allowed', ['extra'], /Unexpected argument 'extra'/],
]))
  test(`${what} is a usage error`, (t) => {
    const stderr = usageError(t, () => parse(args));
    assert.match(stderr, message);
    assert.match(stderr, /^usage: example/m);
  });
