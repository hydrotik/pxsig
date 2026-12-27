// expandEntries: a story's parameters.pxsig is user data, checked before it shapes an entry. No browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expandEntries } from '../src/lib/manifest.mjs';
import { SetupError } from '../src/lib/workspace.mjs';
/** @import { StoryParameters } from '../src/types.js' */

const stories = [{ id: 'a-b--c', importPath: 'src/a.stories.tsx', sigFor: () => 'x.psig' }];
/** @param {unknown} pxsig */
const params = (pxsig) =>
  /** @type {Record<string, StoryParameters>} */ ({ 'a-b--c': { pxsig, tags: [] } });
/** @param {unknown} pxsig */
const expand = (pxsig) => expandEntries({}, stories, params(pxsig));

test('valid parameters shape the entries', () => {
  const { entries } = expand({
    grid: 96,
    delay: 400,
    ignore: ['.live'],
    viewport: [320, 640],
    states: [{ name: 'hover', action: 'hover', target: 'button' }],
    a11y: false,
  });
  assert.deepEqual(
    entries.map((e) => e.id),
    ['a-b--c', 'a-b--c__hover']
  );
  assert.equal(entries[0].grid, 96);
  assert.deepEqual(entries[0].viewport, [320, 640]);
  assert.equal(entries[0].a11y, false);
});

test('null cancels an inherited value, and grid 0 leaves the adaptive grid on', () => {
  const { entries } = expand({ delay: null, target: null, grid: 0 });
  assert.equal(entries[0].delay, undefined);
  assert.equal(entries[0].grid, undefined);
});

test('a state with no action is still an entry (it waits and captures)', () => {
  const { entries } = expand({ states: [{ name: 'loaded', waitFor: '[data-ready]' }] });
  assert.deepEqual(
    entries.map((e) => e.id),
    ['a-b--c', 'a-b--c__loaded']
  );
});

test('a state name, a mode name in an entry id or an action not of its form is a setup error, and no entry is made', () => {
  for (const [pxsig, named] of /** @type {[unknown, RegExp][]} */ ([
    [{ states: [{ name: 'Open Menu', action: 'click' }] }, /state name "Open Menu" \(a-b--c\)/],
    [{ states: [{ name: 'open', action: 'dblclick' }] }, /action "dblclick" \(a-b--c\)/],
    [{ states: [{ name: 'a/b' }] }, /state name "a\/b" \(a-b--c\)/],
  ]))
    assert.throws(
      () => expand(pxsig),
      (/** @type {Error} */ e) => e instanceof SetupError && named.test(e.message),
      JSON.stringify(pxsig)
    );
  // A mode other than the default mode is in its entries' ids; the default mode is in none.
  const modes = { Dark: { globals: '' }, High_Contrast: { globals: '' } };
  const config = { modes, modesByDefault: ['Dark', 'High_Contrast'] };
  assert.throws(
    () => expandEntries(config, stories, params({})),
    /mode name "High_Contrast" \(a-b--c\)/
  );
  assert.doesNotThrow(() =>
    expandEntries({ modes, modesByDefault: ['Dark'] }, stories, params({}))
  );
});

test('a bad parameters.pxsig value is a setup error naming the story and the field', () => {
  for (const [pxsig, field] of /** @type {[unknown, string][]} */ ([
    [{ addModes: 7 }, 'addModes'],
    [{ modes: 'dark' }, 'modes'],
    [{ states: [{ action: 'hover' }] }, 'states'],
    [{ states: [{ name: 'hover', action: 7 }] }, 'states'],
    [{ states: { name: 'hover' } }, 'states'],
    [{ grid: '96' }, 'grid'],
    [{ ignore: '.live' }, 'ignore'],
    [{ viewport: [320] }, 'viewport'],
    [{ delay: -1 }, 'delay'],
    [{ target: 3 }, 'target'],
    [{ gate: 24 }, 'gate'],
    [{ disable: 'no' }, 'disable'],
    [{ detail: 'off' }, 'detail'],
    [{ a11y: 0 }, 'a11y'],
    [{ widths: true }, 'widths'],
    [{ widths: [390, 390] }, 'widths'],
    [{ widths: [100] }, 'widths'],
    [{ widthModes: 'every' }, 'widthModes'],
  ]))
    assert.throws(
      () => expand(pxsig),
      (/** @type {Error & { setup?: boolean }} */ e) =>
        e.setup === true &&
        e.message.startsWith(`story "a-b--c": parameters.pxsig.${field} must be`),
      field
    );
  assert.throws(() => expand(['dark']), /story "a-b--c": parameters.pxsig must be an object/);
});

// A width suite (lib/responsive.mjs): each story at each width, the mode always in the id.
const MODES = {
  dark: { globals: 'theme:dark', colorScheme: /** @type {const} */ ('dark') },
  light: {
    globals: 'theme:light',
    colorScheme: /** @type {const} */ ('light'),
    viewport: /** @type {[number, number]} */ ([800, 500]),
  },
};
/** @param {unknown} pxsig @param {Parameters<typeof expandEntries>[3]} [opts] */
const widthsOf = (pxsig, opts) =>
  expandEntries(
    { modes: MODES, defaultMode: 'dark', viewport: [900, 600] },
    stories,
    params(pxsig),
    { widths: [390, 1280], widthModes: 'default', ...opts }
  );

test('width entries: ids name the mode, the default too, with width, group and the height kept', () => {
  const { entries, skipped } = widthsOf({ states: [{ name: 'open', action: 'click' }] });
  assert.deepEqual(skipped, []);
  assert.deepEqual(
    entries.map((e) => [e.id, e.group, e.width, e.viewport, e.mode, e.state]),
    [
      ['a-b--c@dark-390', 'a-b--c@dark', 390, [390, 600], 'dark', null],
      ['a-b--c@dark-1280', 'a-b--c@dark', 1280, [1280, 600], 'dark', null],
      ['a-b--c__open@dark-390', 'a-b--c__open@dark', 390, [390, 600], 'dark', 'open'],
      ['a-b--c__open@dark-1280', 'a-b--c__open@dark', 1280, [1280, 600], 'dark', 'open'],
    ]
  );
  assert.equal(entries[0].globals, 'theme:dark');
  // The story's own height wins over the mode's and the project's, as for viewport.
  assert.deepEqual(
    widthsOf({ viewport: [320, 1000] }).entries.map((e) => e.viewport),
    [
      [390, 1000],
      [1280, 1000],
    ]
  );
});

test('width entries: the main manifest is unchanged, with no width or group', () => {
  const { entries } = expandEntries({ modes: MODES, defaultMode: 'dark' }, stories, params({}));
  assert.deepEqual(
    entries.map((e) => [e.id, 'width' in e, 'group' in e]),
    [['a-b--c', false, false]]
  );
});

test("width entries: a story's widths replace the suite's; false or [] leave it out, listed", () => {
  assert.deepEqual(
    widthsOf({ widths: [768] }).entries.map((e) => e.id),
    ['a-b--c@dark-768']
  );
  for (const widths of [false, []]) {
    const { entries, skipped } = widthsOf({ widths });
    assert.deepEqual(entries, []);
    assert.deepEqual(skipped, [{ id: 'a-b--c', reason: 'parameters.pxsig.widths' }]);
  }
  // A suite with no widths (the built-in one, unset) has no entries and skips nothing.
  assert.deepEqual(widthsOf({}, { widths: [] }), { entries: [], skipped: [], defaultMode: 'dark' });
  // Outside a width suite, a story's widths are not read.
  assert.deepEqual(
    expandEntries(
      { modes: MODES, defaultMode: 'dark' },
      stories,
      params({ widths: [768] })
    ).entries.map((e) => e.id),
    ['a-b--c']
  );
});

test("width entries: modes from the suite, replaced by the story's widthModes; story modes not read", () => {
  /** @param {unknown} px @param {Parameters<typeof expandEntries>[3]} [o] */
  const ids = (px, o) => widthsOf(px, o).entries.map((e) => e.id);
  assert.deepEqual(ids({ modes: ['light'], addModes: ['light'] }), [
    'a-b--c@dark-390',
    'a-b--c@dark-1280',
  ]);
  assert.deepEqual(ids({}, { widthModes: 'all' }), [
    'a-b--c@dark-390',
    'a-b--c@dark-1280',
    'a-b--c@light-390',
    'a-b--c@light-1280',
  ]);
  assert.deepEqual(ids({ widthModes: ['light', 'nope'] }, { widthModes: 'all' }), [
    'a-b--c@light-390',
    'a-b--c@light-1280',
  ]);
  assert.deepEqual(ids({ widthModes: 'default' }, { widthModes: ['light'] }), [
    'a-b--c@dark-390',
    'a-b--c@dark-1280',
  ]);
  // A mode's own height is kept.
  assert.deepEqual(widthsOf({ widthModes: ['light'] }).entries[0].viewport, [390, 500]);
});

test("width entries: a width whose id is a mode's is a setup error naming the story", () => {
  assert.throws(
    () =>
      expandEntries(
        { modes: { ...MODES, 'dark-768': {} }, defaultMode: 'dark' },
        stories,
        params({ widths: [768] }),
        { widths: [390] }
      ),
    (/** @type {Error & { setup?: boolean }} */ e) =>
      e.setup === true &&
      e.message ===
        'story "a-b--c": width 768 in mode "dark" makes the entry id of mode "dark-768" (@dark-768): rename that mode'
  );
});
