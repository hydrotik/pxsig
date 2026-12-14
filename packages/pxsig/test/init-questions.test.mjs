import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getPath,
  mergePatch,
  plan,
  question,
  QUESTIONS,
  resolveAnswers,
} from '../src/lib/init/questions.mjs';

const detected = {
  srcRoot: 'lib',
  storybook: { configDir: '.storybook', staticDir: null },
  modes: { light: { globals: 'theme:light' }, dark: { globals: 'theme:dark' } },
  widths: {
    candidates: [
      { width: 640, sources: [{ kind: 'media', count: 3, files: 2 }] },
      { width: 768, sources: [{ kind: 'storybook-viewport', name: 'Tablet' }] },
      { width: 1024, sources: [{ kind: 'token', file: 'tokens/size.json', name: 'lg' }] },
    ],
    suggestion: [390, 640, 1024, 1280],
  },
};

/** @param {Record<string, unknown>} [answers] @param {object} [more] */
const run = (answers = {}, more = {}) =>
  resolveAnswers({ dirName: 'web', detected, answers, ...more });

test('the questions are in the design order, each key once', () => {
  const keys = QUESTIONS.map((q) => q.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(keys, [
    'name',
    'label',
    'srcRoot',
    'storybook.url',
    'storybook.configDir',
    'storybook.staticDir',
    'store.layout',
    'modes',
    'defaultMode',
    'a11y',
    'text',
    'react.compiler',
    'capture.widths',
    'responsive.defaultWidth',
    'responsive.reviewEveryWidth',
    'suites.responsive.modes',
    'responsive.sweep.hints',
    'perf.probe',
    'perf.samples',
    'perf.gate',
    'approvals.byStory',
    'enforcement.gates',
    'assistant',
  ]);
});

test('plan: defaults come from the config, else what was detected, else the built-in', () => {
  const { questions } = plan({ dirName: 'web', detected, config: { label: 'Web UI' } });
  const q = Object.fromEntries(questions.map((x) => [x.key, x]));
  assert.equal(q.name.default, 'web');
  assert.equal(q.label.default, 'Web UI');
  assert.equal(q.label.set, true);
  assert.equal(q.name.set, false);
  assert.equal(q.srcRoot.default, 'lib');
  assert.equal(q['storybook.configDir'].default, '.storybook');
  assert.deepEqual(q.defaultMode.default, 'light');
  assert.deepEqual(q['capture.widths'].default, [390, 640, 1024, 1280]);
  assert.deepEqual(q['capture.widths'].detected, detected.widths.candidates);
  assert.equal(q['responsive.defaultWidth'].default, 'desktop');
  // viewport presets are candidates, never sweep hints
  assert.deepEqual(q['responsive.sweep.hints'].default, [640, 1024]);
  assert.deepEqual(q['perf.gate'].default, { default: 'report', ci: 'warn', container: 'warn' });
  assert.deepEqual(q['react.compiler'].choices, ['auto', 'babel', 'oxc', 'off']);
  assert.equal(q.assistant.action, 'setup-assistant');
});

test('plan: person-only questions say so, and when', () => {
  const { questions } = plan({ dirName: 'web' });
  const only = questions.filter((x) => x.personOnly).map((x) => x.key);
  assert.deepEqual(only, ['perf.gate', 'approvals.byStory', 'enforcement.gates']);
  const every = questions.find((x) => x.key === 'responsive.reviewEveryWidth');
  assert.equal(every?.personOnly, false);
  assert.match(String(every?.personOnlyWhen), /turning it off/);
  const on = plan({ dirName: 'web', config: { responsive: { reviewEveryWidth: true } } });
  assert.equal(on.questions.find((x) => x.key === 'responsive.reviewEveryWidth')?.personOnly, true);
});

test('plan: width questions do not apply with no widths', () => {
  const { questions } = plan({ dirName: 'web' });
  const off = questions.filter((x) => x.applies === false).map((x) => x.key);
  assert.deepEqual(off, [
    'responsive.defaultWidth',
    'responsive.reviewEveryWidth',
    'suites.responsive.modes',
  ]);
});

test('every default: the patch leaves out built-in defaults', () => {
  const r = resolveAnswers({ dirName: 'web' });
  assert.deepEqual(r.patch, { srcRoot: 'src' });
  assert.deepEqual(r.refused, []);
  assert.deepEqual(r.actions, []);
  assert.ok(!r.asked.includes('responsive.defaultWidth'));
});

test('every default with detected values: the detected ones are written', () => {
  const r = run();
  assert.deepEqual(r.patch, {
    srcRoot: 'lib',
    storybook: { configDir: '.storybook' },
    modes: detected.modes,
    capture: { widths: [1280, 1024, 640, 390] },
    responsive: { defaultWidth: 1280, sweep: { hints: [640, 1024] } },
  });
});

test('typed answers are read: Enter keeps the default, text becomes the value', () => {
  const r = run({
    name: 'shop',
    label: '',
    'store.layout': 'colocated',
    modes: 'light=theme:light,dark=theme:dark;density:compact',
    defaultMode: 'dark',
    a11y: 'no',
    text: 'off',
    'capture.widths': '360, 1440',
    'responsive.defaultWidth': 'mobile',
    'responsive.reviewEveryWidth': 'yes',
    'suites.responsive.modes': 'all',
    'responsive.sweep.hints': 'none',
    'perf.samples': '3',
    'perf.gate': 'ci=fail',
    'storybook.configDir': 'none',
    assistant: 'y',
  });
  assert.equal(r.patch.name, 'shop');
  assert.equal(r.patch.label, undefined); // the name: the built-in label
  assert.deepEqual(r.patch.store, { layout: 'colocated' });
  assert.deepEqual(getPath(r.patch, 'modes.dark'), { globals: 'theme:dark;density:compact' });
  assert.equal(r.patch.defaultMode, 'dark');
  assert.equal(r.patch.a11y, false);
  assert.equal(r.patch.text, false);
  assert.deepEqual(r.patch.capture, { widths: [360, 1440] });
  assert.deepEqual(r.patch.responsive, { defaultWidth: 360, reviewEveryWidth: true });
  assert.deepEqual(r.patch.suites, { responsive: { widths: true, modes: 'all' } });
  assert.deepEqual(r.patch.perf, {
    samples: 3,
    gate: { default: 'report', ci: 'fail', container: 'warn' },
  });
  assert.equal(r.patch.storybook, undefined);
  assert.deepEqual(r.actions, ['setup-assistant']);
});

test('JSON answers are taken as they are', () => {
  const r = run({ 'capture.widths': [], a11y: false, 'perf.gate': { default: 'warn' } });
  assert.equal(r.patch.capture, undefined);
  assert.equal(getPath(r.patch, 'responsive.defaultWidth'), undefined);
  assert.equal(r.patch.a11y, false);
  assert.equal(getPath(r.patch, 'perf.gate.default'), 'warn');
});

test('bad answers are setup errors naming the key', () => {
  /** @type {[string, unknown, RegExp][]} */
  const cases = [
    ['capture.widths', '100', /capture\.widths: each width must be a whole number from 200/],
    ['capture.widths', '390,390', /may appear once/],
    ['capture.widths', 390, /must be a list/],
    ['label', 'x'.repeat(61), /label: must be at most 60/],
    ['store.layout', 'flat', /must be one of package, colocated/],
    ['a11y', 'maybe', /must be yes or no/],
    ['modes', 'Dark=theme:dark', /"Dark" must be lowercase/],
    ['defaultMode', 'sepia', /defaultMode: must be one of light, dark/],
    ['perf.samples', '9', /must be 0 to 5/],
    ['perf.gate', 'staging=warn', /unknown environment "staging"/],
    ['perf.gate', 'ci=loud', /perf\.gate\.ci: must be one of off, report, warn, fail/],
    ['enforcement.gates', 'visual,speed', /must be one of visual/],
    ['nope', 'x', /nope: is not an init question/],
  ];
  for (const [key, value, re] of cases)
    assert.throws(
      () => run({ [key]: value }),
      (/** @type {any} */ e) => e.setup === true && e.code === 'init-answer' && re.test(e.message),
      key
    );
});

test('an agent: person-only answers are refused with the command, the default kept', () => {
  const answers = {
    'approvals.byStory': true,
    'enforcement.gates': 'visual,a11y',
    'perf.gate': 'default=off,ci=fail',
    'perf.samples': 2,
  };
  const r = run(answers, { agent: true });
  assert.deepEqual(
    r.refused.map((x) => [x.key, x.say]),
    [
      [
        'perf.gate',
        'ask your user to run: pxsig init --set perf.gate=default=off,ci=fail,container=warn in a terminal',
      ],
      [
        'approvals.byStory',
        'ask your user to run: pxsig init --set approvals.byStory=yes in a terminal',
      ],
      [
        'enforcement.gates',
        'ask your user to run: pxsig init --set enforcement.gates=visual,a11y in a terminal',
      ],
    ]
  );
  assert.equal(getPath(r.patch, 'perf.gate'), undefined);
  assert.equal(getPath(r.patch, 'perf.samples'), 2);
  assert.equal(r.patch.approvals, undefined);
  assert.equal(r.patch.enforcement, undefined);
  // the same answers from a person are written
  const p = run(answers);
  assert.deepEqual(p.refused, []);
  assert.deepEqual(p.patch.enforcement, { gates: { visual: 'warn', a11y: 'warn' } });
  assert.equal(getPath(p.patch, 'approvals.byStory'), true);
});

test('an agent may raise a perf gate, or keep the defaults, but not lower one', () => {
  assert.deepEqual(run({ 'perf.gate': 'default=warn' }, { agent: true }).refused, []);
  assert.deepEqual(run({}, { agent: true }).refused, []);
  const config = { perf: { gate: { ci: 'fail' } } };
  const r = run({ 'perf.gate': 'ci=warn' }, { agent: true, config });
  assert.equal(r.refused[0]?.key, 'perf.gate');
});

test('an agent may not turn off reviewEveryWidth the config has on', () => {
  const config = { capture: { widths: [390, 1280] }, responsive: { reviewEveryWidth: true } };
  const off = run({ 'responsive.reviewEveryWidth': 'no' }, { agent: true, config });
  assert.equal(off.refused[0]?.key, 'responsive.reviewEveryWidth');
  assert.equal(off.values['responsive.reviewEveryWidth'], true);
  const fresh = run({ 'responsive.reviewEveryWidth': 'no' }, { agent: true });
  assert.deepEqual(fresh.refused, []);
});

test('an existing config: only the missing keys are asked, and its widths keep their order', () => {
  const config = {
    name: 'web',
    srcRoot: 'src',
    modes: { a: {}, b: {} },
    capture: { widths: [768, 390] },
    text: false,
    enforcement: { default: 'warn' },
  };
  const r = resolveAnswers({
    dirName: 'web',
    detected,
    config,
    onlyMissing: true,
    answers: { 'responsive.defaultWidth': 'mobile' },
  });
  for (const k of ['name', 'srcRoot', 'modes', 'capture.widths', 'text', 'enforcement.gates'])
    assert.ok(!r.asked.includes(k), k);
  assert.ok(r.asked.includes('responsive.defaultWidth'));
  assert.equal(r.patch.capture, undefined);
  assert.equal(getPath(r.patch, 'responsive.defaultWidth'), 390);
  assert.equal(r.patch.modes, undefined);
  const merged = mergePatch(config, r.patch);
  assert.deepEqual(merged.capture, { widths: [768, 390] });
  assert.equal(getPath(merged, 'enforcement.default'), 'warn');
});

test('mergePatch merges objects, replaces arrays and changes neither input', () => {
  const a = { capture: { widths: [1], settleMs: 5 }, x: 1 };
  const b = { capture: { widths: [2] }, y: { z: 1 } };
  assert.deepEqual(mergePatch(a, b), { capture: { widths: [2], settleMs: 5 }, x: 1, y: { z: 1 } });
  assert.deepEqual(a, { capture: { widths: [1], settleMs: 5 }, x: 1 });
});

test('question() finds a question by key', () => {
  assert.equal(question('perf.samples').ask, 'Extra perf samples per capture');
});
