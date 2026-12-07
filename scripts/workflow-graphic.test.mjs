import assert from 'node:assert/strict';
import { test } from 'node:test';
import { colours, crossings, ICONS, LANES, page, px } from './lib/workflow-graphic.mjs';

test('every link joins two cards of its own lane, and every card is linked', () => {
  for (const lane of LANES) {
    const ids = new Set(lane.cards.map((c) => c.id));
    for (const l of lane.links) assert.ok(ids.has(l.from) && ids.has(l.to), `${l.from}→${l.to}`);
    const linked = new Set(lane.links.flatMap((l) => [l.from, l.to]));
    for (const id of ids) assert.ok(linked.has(id), id);
  }
});

test('linked cards share a row or a column, so every connector is one straight line', () => {
  for (const lane of LANES) {
    const at = new Map(lane.cards.map((c) => [c.id, c]));
    for (const l of lane.links) {
      const [a, b] = [at.get(l.from), at.get(l.to)];
      assert.ok(
        a && b && ((a.row ?? 'a') === (b.row ?? 'a') || a.col === b.col),
        `${l.from}→${l.to}`
      );
    }
  }
});

test('colours resolve both themes through the palette', () => {
  const primitives = { palette: { n: { 1: { $value: '#fff' }, 9: { $value: '#000' } } } };
  const role = { $value: '{palette.n.1}', $extensions: { 'com.hydrotik.dark': '{palette.n.9}' } };
  const semantic = {
    color: Object.fromEntries(
      [
        'background',
        'surface',
        'surfaceElevated',
        'border',
        'borderSubtle',
        'text',
        'textMuted',
        'primary',
        'success',
        'warning',
      ].map((r) => [r, role])
    ),
  };
  const c = colours(primitives, semantic);
  assert.equal(c.light.primary, '#fff');
  assert.equal(c.dark.primary, '#000');
  assert.throws(() => colours({ palette: {} }, semantic), /unknown token/);
});

test('px takes whole-pixel dimensions only', () => {
  assert.equal(px('0.5rem'), 8);
  assert.equal(px('1px'), 1);
  assert.throws(() => px('0.1rem'), /whole pixel/);
  assert.throws(() => px('1em'), /not a dimension/);
});

test('crossings finds a line through a third card and a label over a card', () => {
  const boxes = [
    { id: 'a', x: 0, y: 0, w: 10, h: 10 },
    { id: 'b', x: 20, y: 0, w: 10, h: 10 },
    { id: 'c', x: 40, y: 0, w: 10, h: 10 },
  ];
  assert.deepEqual(
    crossings(boxes, [{ from: 'a', to: 'b', x1: 10, y1: 5, x2: 20, y2: 5 }], []),
    []
  );
  assert.deepEqual(crossings(boxes, [{ from: 'a', to: 'c', x1: 10, y1: 5, x2: 40, y2: 5 }], []), [
    'a→c passes through b',
  ]);
  assert.deepEqual(crossings(boxes, [], [{ x: 25, y: 2, w: 4, h: 4, text: 'x' }]), [
    'label x overlaps b',
  ]);
});

/** A page from stand-in tokens. @param {Record<string, string>} icons */
const render = (icons) =>
  page({
    colours: { text: '#000' },
    space: () => 4,
    radius: () => 4,
    size: () => 12,
    sans: 'sans-serif',
    mono: 'monospace',
    caps: '0.1em',
    shadow: 'none',
    fonts: { sans: '', mono: '' },
    icons,
  });

test('the page names every card and icon', () => {
  const html = render(Object.fromEntries(ICONS.map((n) => [n, `<svg data-i="${n}"></svg>`])));
  for (const lane of LANES)
    for (const c of lane.cards) assert.ok(html.includes(`id="${c.id}"`), c.id);
  for (const n of ICONS) assert.ok(html.includes(`data-i="${n}"`), n);
});

test('card text is escaped', () => {
  const card = LANES[0].cards[0];
  const title = card.title;
  card.title = 'A <b> & C';
  try {
    const html = render({});
    assert.ok(html.includes('A &lt;b&gt; &amp; C'));
    assert.ok(!html.includes('A <b> & C'));
  } finally {
    card.title = title;
  }
});
