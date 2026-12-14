/**
 * responsive-config.test.mjs — the width keys (lib/responsive.mjs): capture.widths, a suite's
 * widths and modes, responsive.*, the built-in responsive suite, and the setup error each bad value
 * is when a project loads. In process: a temporary project folder, no CLI, no browser.
 *
 *   node --test packages/pxsig/test/responsive-config.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  checkResponsiveConfig,
  isWidthList,
  responsiveSettings,
  suiteWidths,
  widthModes,
  withBuiltInSuite,
} from '../src/lib/responsive.mjs';
import { suiteOptions } from '../src/lib/setup.mjs';
import { openProject } from '../src/lib/workspace.mjs';
import { tempDir } from './fixture.mjs';
/** @import { Config } from '../src/types.js' */

/** @param {Record<string, unknown>} cfg */
const load = (cfg) => {
  const root = tempDir('responsive');
  mkdirSync(join(root, '.git'));
  writeFileSync(
    join(root, 'pxsig.config.json'),
    JSON.stringify({ version: 1, name: 'ui', ...cfg })
  );
  return openProject({ cwd: root, env: {}, flags: {} });
};
const MODES = { dark: {}, light: {} };
/** @param {Record<string, unknown>} c */
const cfg = (c) => /** @type {Config} */ (/** @type {unknown} */ (c));

test('isWidthList: different whole numbers from 200 to 3840, empty allowed', () => {
  for (const v of [[], [390], [1280, 390, 768], [200, 3840]]) assert.equal(isWidthList(v), true);
  for (const v of [[390, 390], [199], [3841], [390.5], ['390'], 390, null, {}])
    assert.equal(isWidthList(v), false, JSON.stringify(v));
});

test('suiteWidths: true takes capture.widths, a list its own; responsive is built in', () => {
  const c = cfg({
    capture: { widths: [390, 1280] },
    suites: { tablet: { widths: [768] }, all: { widths: true }, matrix: { modes: ['light'] } },
  });
  assert.deepEqual(suiteWidths(c, 'tablet'), [768]);
  assert.deepEqual(suiteWidths(c, 'all'), [390, 1280]);
  assert.equal(suiteWidths(c, 'matrix'), null);
  assert.deepEqual(suiteWidths(c, 'responsive'), [390, 1280]);
  assert.deepEqual(suiteWidths(cfg({ capture: {}, suites: {} }), 'responsive'), []);
  assert.equal(suiteWidths(cfg({ suites: {} }), 'nightly'), null);
});

test('widthModes: the default mode, every mode, or the named ones that exist', () => {
  assert.deepEqual(widthModes(undefined, MODES, 'dark'), ['dark']);
  assert.deepEqual(widthModes('default', MODES, 'dark'), ['dark']);
  assert.deepEqual(widthModes('all', MODES, 'dark'), ['dark', 'light']);
  assert.deepEqual(widthModes(['light', 'nope', 'light'], MODES, 'dark'), ['light']);
});

test('withBuiltInSuite adds responsive only with widths and no suite of that name', () => {
  assert.deepEqual(withBuiltInSuite(cfg({ capture: { widths: [] }, suites: {} })), {});
  assert.deepEqual(withBuiltInSuite(cfg({ capture: { widths: [390] }, suites: {} })), {
    responsive: { widths: true },
  });
  const own = { responsive: { widths: [768] } };
  assert.deepEqual(withBuiltInSuite(cfg({ capture: { widths: [390] }, suites: own })), own);
});

test('responsiveSettings: defaultWidth defaults to the first width in configured order', () => {
  assert.deepEqual(responsiveSettings(cfg({ capture: { widths: [1280, 390] }, suites: {} })), {
    widths: [1280, 390],
    defaultWidth: 1280,
    reviewEveryWidth: false,
  });
  assert.deepEqual(
    responsiveSettings(
      cfg({
        capture: { widths: [390, 1280] },
        suites: {},
        responsive: { defaultWidth: 390, reviewEveryWidth: true },
      })
    ),
    { widths: [390, 1280], defaultWidth: 390, reviewEveryWidth: true }
  );
  assert.equal(responsiveSettings(cfg({ suites: {} })).defaultWidth, null);
});

test('checkResponsiveConfig: each bad value is a setup error naming the key', () => {
  for (const [c, said] of /** @type {[Record<string, unknown>, RegExp][]} */ ([
    [{ capture: { widths: [390, 390] } }, /capture\.widths must be a list of different/],
    [{ capture: { widths: [100] } }, /capture\.widths must be/],
    [{ suites: { t: { widths: 'yes' } } }, /suites\.t\.widths must be true or a list/],
    [{ suites: { t: { widths: [5000] } } }, /suites\.t\.widths must be/],
    [
      { suites: { t: { modes: 'every' } } },
      /suites\.t\.modes must be a list of mode names or "all"/,
    ],
    [{ responsive: [] }, /responsive must be an object/],
    [
      { responsive: { reviewEveryWidth: 'yes' } },
      /responsive\.reviewEveryWidth must be true or false/,
    ],
    [
      { capture: { widths: [390, 1280] }, responsive: { defaultWidth: 768 } },
      /responsive\.defaultWidth 768 is not one of the responsive suite's widths \(390, 1280\)/,
    ],
    [{ responsive: { defaultWidth: 390 } }, /\(none set\)/],
    [
      {
        capture: { widths: [390] },
        suites: { responsive: { modes: ['dark'] } },
        responsive: { defaultWidth: 390 },
      },
      /suites\.responsive has no widths: add "widths": true to it/,
    ],
  ]))
    assert.throws(
      () => checkResponsiveConfig(cfg({ suites: {}, ...c }), MODES, 'ui'),
      (/** @type {Error & { setup?: boolean }} */ e) =>
        e.setup === true && e.message.startsWith('project "ui": ') && said.test(e.message),
      JSON.stringify(c)
    );
  // An explicit responsive suite's list is the one defaultWidth must be in.
  checkResponsiveConfig(
    cfg({ suites: { responsive: { widths: [768] } }, responsive: { defaultWidth: 768 } }),
    MODES,
    'ui'
  );
});

test("a width whose id is another mode's is refused: dark at 390 and a mode named dark-390", () => {
  assert.throws(
    () =>
      checkResponsiveConfig(
        cfg({ capture: { widths: [390] }, suites: {} }),
        { dark: {}, 'dark-390': {} },
        'ui'
      ),
    /width 390 in mode "dark" makes the entry id of mode "dark-390" \(@dark-390\)/
  );
  assert.throws(
    () =>
      checkResponsiveConfig(
        cfg({ suites: { t: { widths: [768] } } }),
        { light: {}, 'light-768': {} },
        'ui'
      ),
    /mode "light-768"/
  );
});

test('a loaded project: defaults, the built-in responsive suite, and a bad key refused', () => {
  const plain = load({});
  assert.deepEqual(plain.config.capture.widths, []);
  assert.deepEqual(plain.config.responsive, { defaultWidth: null, reviewEveryWidth: false });
  assert.equal(plain.config.suites.responsive, undefined);
  // No widths: the built-in suite still resolves, with none.
  assert.deepEqual(suiteOptions(plain, 'responsive'), { widths: [], widthModes: 'default' });

  const P = load({
    capture: { widths: [390, 768, 1280] },
    modes: { dark: { colorScheme: 'dark' }, light: { colorScheme: 'light' } },
    suites: { matrix: { modes: ['light'] }, tablet: { widths: [768], modes: 'all' } },
  });
  assert.deepEqual(P.config.suites.responsive, { widths: true });
  assert.deepEqual(suiteOptions(P, 'responsive'), {
    widths: [390, 768, 1280],
    widthModes: 'default',
  });
  assert.deepEqual(suiteOptions(P, 'tablet'), { widths: [768], widthModes: ['dark', 'light'] });
  assert.deepEqual(suiteOptions(P, 'matrix'), { addModes: ['light'], modes: ['light'] });
  assert.throws(() => suiteOptions(P, 'nightly'), /has no suite "nightly"/);

  assert.throws(
    () => load({ capture: { widths: [390] }, responsive: { defaultWidth: 1280 } }),
    /project "ui": responsive\.defaultWidth 1280 is not one of/
  );
});
