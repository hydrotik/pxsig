import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getPath,
  applyOps,
  plan,
  question,
  QUESTIONS,
  resolveAnswers,
} from '../src/lib/init/questions.mjs';
import { detected, run } from './init-questions-fixture.mjs';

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
    'react',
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
  assert.deepEqual(q.defaultMode.default, 'light'); // after the detected modes are accepted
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
  assert.deepEqual(only, [
    'a11y',
    'text',
    'perf.probe',
    'react',
    'perf.gate',
    'approvals.byStory',
    'enforcement.gates',
  ]);
  const every = questions.find((x) => x.key === 'responsive.reviewEveryWidth');
  assert.equal(every?.personOnly, false);
  assert.match(String(every?.personOnlyWhen), /turning it off/);
  const on = plan({ dirName: 'web', config: { responsive: { reviewEveryWidth: true } } });
  assert.equal(on.questions.find((x) => x.key === 'responsive.reviewEveryWidth')?.personOnly, true);
});

test("plan: width questions do not apply with no widths, nor the probe's follow-up", () => {
  const { questions } = plan({ dirName: 'web' });
  const off = questions.filter((x) => x.applies === false).map((x) => x.key);
  assert.deepEqual(off, [
    'responsive.defaultWidth',
    'responsive.reviewEveryWidth',
    'suites.responsive.modes',
    'react',
  ]);
});

test('Enter on every question: the built-in defaults write nothing, detected ones are written', () => {
  const none = resolveAnswers({ dirName: 'web' });
  assert.deepEqual([none.ops, none.refused, none.actions], [[], [], []]);
  for (const agent of [false, true]) {
    const r = resolveAnswers({ dirName: 'web', detected, agent });
    assert.deepEqual(r.refused, []);
    assert.deepEqual(r.config, {
      srcRoot: 'lib',
      storybook: { configDir: '.storybook' },
      modes: detected.modes,
      capture: { widths: [1280, 1024, 640, 390] },
      responsive: { defaultWidth: 1280, sweep: { hints: [640, 1024] } },
    });
  }
  // a key the config has keeps its value
  const config = { srcRoot: 'src', capture: { widths: [390] } };
  const kept = resolveAnswers({ dirName: 'web', detected, config });
  assert.equal(kept.config.srcRoot, 'src');
  assert.deepEqual(getPath(kept.config, 'capture.widths'), [390]);
});

test('typed answers become operations on exactly their keys', () => {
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
  assert.deepEqual(r.config, {
    name: 'shop',
    storybook: { configDir: null },
    store: { layout: 'colocated' },
    modes: { light: { globals: 'theme:light' }, dark: { globals: 'theme:dark;density:compact' } },
    defaultMode: 'dark',
    a11y: false,
    text: false,
    capture: { widths: [360, 1440] },
    responsive: { defaultWidth: 360, reviewEveryWidth: true },
    suites: { responsive: { widths: true, modes: 'all' } },
    perf: { samples: 3, gate: { default: 'report', ci: 'fail', container: 'warn' } },
  });
  assert.deepEqual(r.actions, ['setup-assistant']);
  assert.ok(r.ops.every((o) => o.op === 'set'));
});

test('JSON answers are taken as they are; null removes', () => {
  const config = { capture: { widths: [390] }, a11y: false, perf: { samples: 2 } };
  const r = run({ 'capture.widths': [], a11y: null, 'perf.gate': { default: 'warn' } }, { config });
  assert.deepEqual(r.ops, [
    { op: 'remove', key: 'a11y' },
    { op: 'remove', key: 'capture.widths' },
    { op: 'set', key: 'perf.gate', value: { default: 'warn', ci: 'warn', container: 'warn' } },
  ]);
  assert.deepEqual(r.config, {
    perf: { samples: 2, gate: { default: 'warn', ci: 'warn', container: 'warn' } },
  });
});

test('applyOps sets whole values, removes keys and the parents they empty, changes no input', () => {
  const config = {
    react: false,
    modes: { a: {}, b: {} },
    suites: { responsive: { modes: 'all' } },
  };
  const ops = /** @type {const} */ ([
    { op: 'set', key: 'react.compiler', value: 'babel' },
    { op: 'set', key: 'modes', value: { c: {} } },
    { op: 'remove', key: 'suites.responsive.modes' },
    { op: 'remove', key: 'not.there' },
  ]);
  assert.deepEqual(applyOps(config, [...ops]), { react: { compiler: 'babel' }, modes: { c: {} } });
  assert.deepEqual(config.modes, { a: {}, b: {} });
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
    ['defaultMode', 'sepia', /defaultMode: must be one of default/],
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
  assert.deepEqual(r.config, { perf: { samples: 2 } });
  // the same answers from a person are written
  const p = run(answers);
  assert.deepEqual(p.refused, []);
  assert.deepEqual(p.config.enforcement, { gates: { visual: 'warn', a11y: 'warn' } });
  assert.equal(getPath(p.config, 'approvals.byStory'), true);
});

test('an agent may raise a perf gate, or keep the defaults, but not lower one', () => {
  assert.deepEqual(run({ 'perf.gate': 'default=warn' }, { agent: true }).refused, []);
  assert.deepEqual(run({}, { agent: true }).refused, []);
  const config = { perf: { gate: { ci: 'fail' } } };
  const r = run({ 'perf.gate': 'ci=warn' }, { agent: true, config });
  assert.equal(r.refused[0]?.key, 'perf.gate');
});

test('question() finds a question by key', () => {
  assert.equal(question('perf.samples').ask, 'Extra perf samples per capture');
});

test('an agent may not turn off a11y or the perf probe; a person may', () => {
  const r = run({ a11y: 'no', 'perf.probe': false }, { agent: true });
  assert.deepEqual(
    r.refused.map((x) => [x.key, x.say]),
    [
      ['a11y', 'ask your user to run: pxsig init --set a11y=no in a terminal'],
      ['perf.probe', 'ask your user to run: pxsig init --set perf.probe=no in a terminal'],
    ]
  );
  assert.deepEqual(r.ops, []);
  const p = run({ a11y: 'no', 'perf.probe': false });
  assert.deepEqual(p.refused, []);
  assert.deepEqual(p.config, { a11y: false, perf: { probe: false } });
});

test('an agent may not turn text capture off; a person may, and an agent saying no is not refused on a config with it off', () => {
  const r = run({ text: 'no' }, { agent: true });
  assert.deepEqual(
    r.refused.map((x) => [x.key, x.say]),
    [['text', 'ask your user to run: pxsig init --set text=no in a terminal']]
  );
  assert.deepEqual(r.ops, []);
  assert.deepEqual(run({ text: 'no' }).config, { text: false });
  const q = (/** @type {Record<string, unknown>} */ config) =>
    plan({ dirName: 'web', config }).questions.find((x) => x.key === 'text');
  assert.equal(q({})?.personOnlyWhen, 'turning it off');
  assert.equal(q({ text: { ignore: ['.clock'] } })?.personOnly, true);
  for (const off of [false, 'off']) {
    assert.equal(q({ text: off })?.personOnly, false);
    assert.deepEqual(run({ text: 'no' }, { agent: true, config: { text: off } }).refused, []);
  }
});

test('gate names are written trimmed; plan defaults read the config', () => {
  const r = run({ 'enforcement.gates': [' visual'] });
  assert.deepEqual(r.config.enforcement, { gates: { visual: 'warn' } });
  const config = {
    capture: { widths: [390] },
    suites: { responsive: { modes: ['dark'] } },
    enforcement: { gates: { a11y: 'warn', visual: 'enforce' } },
  };
  const q = Object.fromEntries(plan({ dirName: 'web', config }).questions.map((x) => [x.key, x]));
  assert.deepEqual(q['suites.responsive.modes'].default, ['dark']);
  assert.deepEqual(q['enforcement.gates'].default, ['a11y']);
});
