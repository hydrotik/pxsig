// lib/term.mjs pretty output. No terminal: stdout is captured.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countText, emit, meter, progress, stepLine } from '../src/lib/term.mjs';

/** @param {() => void} fn */
const captured = (fn) => {
  let out = '';
  const write = process.stdout.write;
  process.stdout.write = (/** @type {string} */ s) =>
    ((out += s), true);
  try {
    fn();
  } finally {
    process.stdout.write = write;
  }
  return out;
};

test('pretty output prints a cell with an unknown colour name without colour', () => {
  const out = captured(() =>
    emit('pretty', [{ kv: [['state', { text: 'ready', color: 'chartreuse' }]] }])
  );
  assert.match(out, /state\S*\s+ready/);
  assert.equal(out[out.indexOf('ready') - 1], ' ', 'no colour code before the text');
});

test('a Markdown table cell keeps its pipes and backslashes inside the cell', () => {
  const out = captured(() =>
    emit('markdown', [
      {
        table: {
          cols: [
            { key: 'a', label: 'A' },
            { key: 'b', label: 'B' },
          ],
          rows: [{ a: 'x\\|y', b: 'one\r\ntwo | three\\' }],
        },
      },
    ])
  );
  const row = out.split('\n')[2];
  assert.equal(row, '| x\\\\\\|y | one two \\| three\\\\ |');
  // The row splits only at its own delimiters: an escaped character never ends a cell.
  const cells = row.replace(/\\./g, '__').split('|');
  assert.equal(cells.length, 4, row);
});

test('a meter fills its cells in proportion, and stays empty with nothing to count', () => {
  assert.equal(meter(24, 40), '████████████░░░░░░░░');
  assert.equal(meter(40, 40, 4), '████');
  assert.equal(meter(0, 0, 4), '░░░░');
  assert.equal(meter(9, 4, 4), '████', 'never past full');
});

test('a counted step shows its label, a bar, the count and the screen it is on', () => {
  assert.equal(
    countText('Rendering', 24, 40, 'shell.top-bar 3 · light'),
    'Rendering      ████████████░░░░░░░░  24/40  shell.top-bar 3 · light'
  );
  // The count keeps its width as it grows, so the bar does not move.
  assert.equal(countText('Rendering', 3, 40).length, countText('Rendering', 40, 40).length);
});

test('a step line lines its time up in a column, and is cut rather than wrapped', () => {
  // No column: the spinner line as it always was.
  assert.equal(stepLine('✓', 'Done', '1.0 s'), '✓ Done 1.0 s');
  const a = stepLine('✓', 'Container started', '2.1 s', { column: 30 });
  const b = stepLine('✓', 'Compared with baselines · 40 match', '61.0 s', { column: 30 });
  assert.equal(a, `✓ ${'Container started'.padEnd(30)}   2.1 s`);
  assert.equal(a.length, b.length - 4, 'a longer text pushes only its own time');
  const cut = stepLine('⠹', 'x'.repeat(100), '1.0 s', { column: 30, cols: 40 });
  assert.equal(Array.from(cut).length, 39);
  assert.match(cut, /x…   1\.0 s$/);
  assert.equal(
    stepLine('✓', 'a', '1 s', { column: 4, paint: (s) => `<${s}>` }),
    '✓ a    <    1 s>'
  );
});

test('plain progress prints a line at the start and one with its time at the end, saying when it failed', () => {
  let err = '';
  let out = '';
  const [e, o] = [process.stderr.write, process.stdout.write];
  process.stderr.write = (/** @type {string} */ s) =>
    ((err += s), true);
  process.stdout.write = (/** @type {string} */ s) =>
    ((out += s), true);
  try {
    const p = progress('plain', 'Rendering', { column: 52 });
    p.count(3, 40, 'inspector.header 1 · dark');
    p.log('[dashboard] checking 40 screens');
    p.done('Rendered 40/40');
    progress('plain', 'Comparing with baselines').done(null, false);
  } finally {
    [process.stderr.write, process.stdout.write] = [e, o];
  }
  assert.match(
    err,
    /^Rendering…\nRendered 40\/40 \(\d+\.\d s\)\nComparing with baselines…\nComparing with baselines: failed \(\d+\.\d s\)\n$/
  );
  assert.equal(out, '[dashboard] checking 40 screens\n');
  // oxlint-disable-next-line no-control-regex -- no escape codes in plain output
  assert.doesNotMatch(err + out, /\x1b|\r/);
});
