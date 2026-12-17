import { test } from 'node:test';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {
  DRAWN,
  installSeededRandom,
  RANDOM_SEED,
  remountIfDrawn,
} from '../src/lib/capture/seeded-random.mjs';

/** @param {number} n */
const draw = (n) => Array.from({ length: n }, () => Math.random());

/** A minimal Storybook channel: `on` and a synchronous `emit`, as the preview's is. */
function fakeChannel() {
  /** @type {Map<string, ((p: unknown) => void)[]>} */
  const ls = new Map();
  return {
    /** @param {string} e @param {(p: unknown) => void} f */
    on: (e, f) => ls.set(e, [...(ls.get(e) ?? []), f]),
    /** @param {string} e @param {(p: unknown) => void} f */
    off: (e, f) =>
      ls.set(
        e,
        (ls.get(e) ?? []).filter((g) => g !== f)
      ),
    /** @param {string} e @param {unknown} p */
    emit: (e, p) => (ls.get(e) ?? []).forEach((f) => f(p)),
  };
}

/**
 * A page's globals for one test: the generator installed (and Storybook's channel set when asked),
 * then the real Math.random and the globals put back.
 * @template T
 * @param {(page: { prepared: (id: string) => void }) => T} fn
 * @param {{ seed?: number, storybook?: boolean }} [opts]
 * @returns {T}
 */
function onPage(fn, { seed = RANDOM_SEED, storybook = true } = {}) {
  const real = Math.random;
  const g = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));
  try {
    installSeededRandom(seed);
    const ch = fakeChannel();
    if (storybook) g.__STORYBOOK_ADDONS_CHANNEL__ = ch;
    return fn({
      prepared: (id) => {
        ch.emit('storyRenderPhaseChanged', { newPhase: 'loading', storyId: id });
        ch.emit('storyRenderPhaseChanged', { newPhase: 'rendering', storyId: id });
      },
    });
  } finally {
    Math.random = real;
    delete g.__pxsigDrawn;
    delete g.__STORYBOOK_ADDONS_CHANNEL__;
  }
}

test('successive calls differ: 1,000 draws are all distinct', () => {
  const xs = onPage(() => draw(1000));
  assert.equal(new Set(xs).size, xs.length);
});

test('the same seed gives the same sequence, another seed another', () => {
  assert.deepEqual(
    onPage(() => draw(50)),
    onPage(() => draw(50))
  );
  assert.notDeepEqual(
    onPage(() => draw(50)),
    onPage(() => draw(50), { seed: RANDOM_SEED + 1 })
  );
});

test('values are in [0, 1), with a mean near 0.5 and both ends reached', () => {
  const xs = onPage(() => draw(10000));
  assert.ok(xs.every((/** @type {number} */ x) => x >= 0 && x < 1));
  const mean =
    xs.reduce((/** @type {number} */ a, /** @type {number} */ b) => a + b, 0) / xs.length;
  assert.ok(Math.abs(mean - 0.5) < 0.02, `mean ${mean}`);
  assert.ok(xs.some((x) => x < 0.1) && xs.some((x) => x > 0.9));
});

test("a story's values depend only on its own id, not on the stories rendered before it", () => {
  // Opened on b: b's module drew while loading, then b, a and c render in place.
  const inFile = onPage(({ prepared }) => {
    draw(9);
    prepared('b');
    draw(4);
    prepared('a');
    const a = draw(10);
    prepared('c');
    return a;
  });
  // A subset run: the page opens on a alone, with other draws while loading.
  const alone = onPage(({ prepared }) => {
    draw(2);
    prepared('a');
    return draw(10);
  });
  assert.deepEqual(inFile, alone);
});

test('different stories get different values, so ids made while rendering do not collide', () => {
  const [a, b] = onPage(({ prepared }) => {
    prepared('button--primary');
    const x = draw(5);
    prepared('button--secondary');
    return [x, draw(5)];
  });
  assert.equal(new Set([...a, ...b]).size, 10);
});

/** Reference mulberry32, written apart from the module. @param {number} seed @param {number} n */
function mulberry32(seed, n) {
  let a = seed >>> 0;
  return Array.from({ length: n }, () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
}

test('before any story renders, the sequence is mulberry32 from the seed', () => {
  assert.deepEqual(
    onPage(() => draw(5)),
    mulberry32(RANDOM_SEED, 5)
  );
});

test('the function is self-contained, as an init script must be', () => {
  // Playwright sends the source text: run from it alone, in a fresh context with its own Math.
  const src = `(${installSeededRandom.toString()})(${RANDOM_SEED});
    const ls = [];
    globalThis.__STORYBOOK_ADDONS_CHANNEL__ = { on: (e, f) => ls.push(f) };
    const before = Array.from({ length: 3 }, () => Math.random());
    ls.forEach((f) => f({ newPhase: 'rendering', storyId: 'a' }));
    [before, Array.from({ length: 3 }, () => Math.random())]`;
  const [before, a] = vm.runInNewContext(src, {});
  const expected = onPage(({ prepared }) => {
    const b = draw(3);
    prepared('a');
    return [b, draw(3)];
  });
  assert.deepEqual([Array.from(before), Array.from(a)], expected);
});

test('the page counts draws since the last story reseed, and not before the first', () => {
  onPage(({ prepared }) => {
    draw(3);
    assert.equal(DRAWN(), -1, 'not counted before a story reseed');
    prepared('a');
    assert.equal(DRAWN(), 0);
    draw(2);
    assert.equal(DRAWN(), 2);
  });
});

/**
 * A preview whose channel answers `forceRemount` for the current story with a new render.
 * @param {string} current
 * @param {string} [phase] the current render's phase
 */
function fakePreview(current, phase = 'finished') {
  const ch = fakeChannel();
  /** @type {string[]} */
  const remounted = [];
  ch.on('forceRemount', (p) => {
    const { storyId } = /** @type {{ storyId: string }} */ (p);
    remounted.push(storyId);
    ch.emit('storyRenderPhaseChanged', { newPhase: 'rendering', storyId });
    ch.emit('storyRendered', storyId);
  });
  return {
    preview: { channel: ch, currentRender: { id: current, phase } },
    remounted,
  };
}

test('after a load whose render drew, the story is remounted from its seed', async () => {
  const real = Math.random;
  const g = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));
  try {
    installSeededRandom(RANDOM_SEED);
    const { preview, remounted } = fakePreview('a');
    g.__STORYBOOK_ADDONS_CHANNEL__ = preview.channel;
    g.__STORYBOOK_PREVIEW__ = preview;
    preview.channel.emit('storyRenderPhaseChanged', { newPhase: 'rendering', storyId: 'a' });
    const first = draw(5); // the first render's draws, the renderer's among them
    assert.equal(await remountIfDrawn('a'), true);
    assert.deepEqual(remounted, ['a']);
    assert.equal(DRAWN(), 0);
    // Nothing drew since: no second remount.
    assert.equal(await remountIfDrawn('a'), false);
    // The remounted story draws from a's seed again, without the renderer's values.
    assert.deepEqual(draw(3), first.slice(0, 3));
    // Another story than the current one: never.
    draw(1);
    assert.equal(await remountIfDrawn('b'), false);
    assert.deepEqual(remounted, ['a']);
  } finally {
    Math.random = real;
    for (const k of ['__pxsigDrawn', '__STORYBOOK_ADDONS_CHANNEL__', '__STORYBOOK_PREVIEW__'])
      delete g[k];
  }
});

test('a render that has not finished is remounted only once it finishes, within 1 s', async () => {
  const real = Math.random;
  const g = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));
  try {
    installSeededRandom(RANDOM_SEED);
    for (const [phase, finishes, expected] of /** @type {const} */ ([
      ['completing', true, true],
      ['rendering', false, false],
    ])) {
      const { preview, remounted } = fakePreview('a', phase);
      g.__STORYBOOK_ADDONS_CHANNEL__ = preview.channel;
      g.__STORYBOOK_PREVIEW__ = preview;
      preview.channel.emit('storyRenderPhaseChanged', { newPhase: 'rendering', storyId: 'a' });
      draw(2);
      const p = remountIfDrawn('a');
      assert.deepEqual(remounted, [], `${phase}: not before it finishes`);
      if (finishes)
        preview.channel.emit('storyRenderPhaseChanged', { newPhase: 'finished', storyId: 'a' });
      assert.equal(await p, expected, phase);
      assert.deepEqual(remounted, expected ? ['a'] : [], phase);
    }
  } finally {
    Math.random = real;
    for (const k of ['__pxsigDrawn', '__STORYBOOK_ADDONS_CHANNEL__', '__STORYBOOK_PREVIEW__'])
      delete g[k];
  }
});
