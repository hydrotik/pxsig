// .github/workflows: every action and reusable workflow from another repository is pinned to a
// full-length commit SHA, and a `docker://` image to its sha256 digest, so a moved tag or branch
// does not change what runs. Local ones (`./…`) are this repository's own files. It reads
// block-style `uses:` lines (`uses: x` or `- uses: x`), the form every workflow here is written in;
// flow-style mappings (`{ uses: x }`) are not read.
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../.github/workflows/', import.meta.url));

/**
 * Each block-style `uses:` value in a workflow file, with its line number.
 * @param {string} text
 * @returns {{ line: number, ref: string }[]}
 */
function usesIn(text) {
  return text.split('\n').flatMap((l, i) => {
    const m = /^\s*(?:-\s+)?uses:\s*(['"]?)([^'"\s#]+)\1/.exec(l);
    return m ? [{ line: i + 1, ref: m[2] }] : [];
  });
}

/** @param {string} ref */
const pinned = (ref) =>
  ref.startsWith('./') ||
  (ref.startsWith('docker://') ? /@sha256:[0-9a-f]{64}$/ : /@[0-9a-f]{40}$/).test(ref);

test('usesIn reads step and job `uses:`, single-, double- or unquoted; pinned wants a SHA', () => {
  const text = [
    'jobs:',
    '  a:',
    '    uses: ./.github/workflows/x.yml',
    '    steps:',
    `      - uses: actions/checkout@${'a'.repeat(40)} # v7`,
    "      - uses: 'owner/x@v1'",
    `      - uses: "owner/y@${'b'.repeat(40)}"`,
    '      - name: no',
    '        run: echo uses: nothing',
  ].join('\n');
  assert.deepEqual(usesIn(text), [
    { line: 3, ref: './.github/workflows/x.yml' },
    { line: 5, ref: `actions/checkout@${'a'.repeat(40)}` },
    { line: 6, ref: 'owner/x@v1' },
    { line: 7, ref: `owner/y@${'b'.repeat(40)}` },
  ]);
  assert.deepEqual(
    usesIn(text).map((u) => pinned(u.ref)),
    [true, true, false, true]
  );
  assert.equal(pinned(`owner/x@${'a'.repeat(39)}`), false);
  assert.equal(pinned('owner/x@main'), false);
  assert.equal(pinned(`docker://alpine@sha256:${'c'.repeat(64)}`), true);
  assert.equal(pinned('docker://alpine:3.20'), false);
  assert.equal(pinned(`docker://alpine@${'c'.repeat(40)}`), false);
});

test('every block-style `uses:` line in .github/workflows is pinned', () => {
  const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(files.length > 0);
  const loose = files.flatMap((f) =>
    usesIn(readFileSync(join(dir, f), 'utf8'))
      .filter((u) => !pinned(u.ref))
      .map((u) => `${f}:${u.line} ${u.ref}`)
  );
  assert.deepEqual(loose, [], 'pin each to the full commit SHA, with the tag in a comment');
});
