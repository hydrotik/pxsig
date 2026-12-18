/**
 * init's "Performance probe" question against what a run does (lib/react/config.mjs
 * `reactSettings`): the default it shows is the probe as a run reads it, `react.renders` (its older
 * name) and `react: false` included, and the person-only rule follows that value. Under React off,
 * a person's yes asks whether to turn React on: only that yes writes the probe.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plan, resolveAnswers } from '../src/lib/init/questions.mjs';
import { askPerson } from '../src/lib/init/session.mjs';
import { reactSettings } from '../src/lib/react/config.mjs';

const probeIn = (/** @type {Record<string, unknown>} */ config) =>
  plan({ dirName: 'web', config }).questions.find((q) => q.key === 'perf.probe');
const runs = (/** @type {unknown} */ config) =>
  reactSettings(config, { env: {}, warn: () => {} }).renders;

const CONFIGS = [
  {},
  { react: false },
  { react: 'off' },
  { react: true },
  { react: { compiler: false } },
  { react: { renders: true } },
  { react: { renders: false } },
  { react: { renders: false }, perf: { probe: true } },
  { react: { renders: true }, perf: { probe: false } },
  { perf: { probe: true } },
  { perf: { probe: false } },
];

test('the default shown is what a run does, and turning it off is person-only only while on', () => {
  for (const config of CONFIGS) {
    const q = probeIn(config);
    const at = JSON.stringify(config);
    assert.equal(q?.default, runs(config), `${at}: default`);
    assert.equal(q?.personOnly, runs(config), `${at}: personOnly`);
  }
});

test('react.renders: false: no is the answer already, yes takes out react.renders', () => {
  const config = { react: { renders: false } };
  const no = resolveAnswers({
    dirName: 'web',
    config,
    agent: true,
    answers: { 'perf.probe': 'no' },
  });
  assert.deepEqual([no.ops, no.refused], [[], []]);
  const person = resolveAnswers({ dirName: 'web', config, answers: { 'perf.probe': 'yes' } });
  assert.deepEqual(person.ops, [
    { op: 'set', key: 'perf.probe', value: true },
    { op: 'remove', key: 'react.renders' },
  ]);
  assert.equal(runs(person.config), true);
  // an agent may not change a key the config already sets
  const agent = resolveAnswers({
    dirName: 'web',
    config,
    agent: true,
    answers: { 'perf.probe': 'yes' },
  });
  assert.deepEqual(agent.ops, []);
  assert.match(agent.refused[0].say, /^the config already sets react\.renders: /);
});

test('on by default: an agent may not turn it off, a person may', () => {
  const ask = { dirName: 'web', config: {}, answers: { 'perf.probe': 'no' } };
  const agent = resolveAnswers({ ...ask, agent: true });
  assert.deepEqual(agent.ops, []);
  assert.match(agent.refused[0].say, /pxsig init --set perf\.probe=/);
  const person = resolveAnswers(ask);
  assert.deepEqual(person.ops, [{ op: 'set', key: 'perf.probe', value: false }]);
  assert.equal(runs(person.config), false);
});

const FOLLOW_UP = 'perf.probe needs React analysis, which is off. Turn it on?';
/** @param {Record<string, unknown>} config @param {Record<string, unknown>} answers @param {boolean} [agent] */
const answer = (config, answers, agent = false) =>
  resolveAnswers({ dirName: 'web', config, answers, agent });

test('React off: yes asks to turn React on; only a yes to that writes the probe', () => {
  for (const react of [false, 'off']) {
    const config = { react };
    const at = JSON.stringify(config);
    const follow = (/** @type {Record<string, unknown>} */ answers) =>
      plan({ dirName: 'web', config, answers }).questions.find((q) => q.key === 'react');
    assert.equal(follow({})?.applies, false, `${at}: not asked before a yes`);
    assert.equal(follow({ 'perf.probe': 'no' })?.applies, false, `${at}: not asked after no`);
    const asked = follow({ 'perf.probe': 'yes' });
    assert.deepEqual(
      [asked?.applies, asked?.ask, asked?.default, asked?.personOnly],
      [undefined, FOLLOW_UP, false, true],
      at
    );
    // Enter and no: the probe's yes is taken back, nothing is written
    for (const back of [{}, { react: 'no' }]) {
      const r = answer(config, { 'perf.probe': 'yes', ...back });
      assert.deepEqual([r.ops, r.config], [[], config], `${at} ${JSON.stringify(back)}`);
    }
    const on = answer(config, { 'perf.probe': 'yes', react: 'yes' });
    assert.deepEqual(on.ops, [
      { op: 'set', key: 'perf.probe', value: true },
      { op: 'set', key: 'react', value: true },
    ]);
    assert.equal(runs(on.config), true, `${at}: the probe runs`);
  }
});

test('React off: no on the follow-up leaves a perf.probe the config has as it is', () => {
  const config = { react: false, perf: { probe: false } };
  assert.deepEqual(answer(config, { 'perf.probe': 'yes', react: 'no' }).ops, []);
});

test('React off: the config returned is the operations returned, applied', () => {
  const config = { react: false, perf: {} };
  const r = answer(config, { 'perf.probe': 'yes', react: 'no' });
  assert.deepEqual([r.ops, r.config], [[], config]);
});

test('React off: an agent may not answer yes, nor turn React on', () => {
  const config = { react: false };
  const say =
    'the config already sets react: ask your user to run: pxsig init --set perf.probe=yes in a terminal';
  for (const answers of [{ 'perf.probe': 'yes' }, { 'perf.probe': 'yes', react: 'yes' }]) {
    const r = answer(config, answers, true);
    assert.deepEqual([r.ops, r.refused.map((x) => x.say)], [[], [say]], JSON.stringify(answers));
  }
});

test('React off: the follow-up takes yes or no, never null (no removing `react` past it)', () => {
  for (const react of [false, 'off']) {
    assert.throws(
      () => answer({ react }, { 'perf.probe': 'yes', react: null }),
      /react: must be yes or no/
    );
  }
});

test('askPerson: a yes under React off asks the follow-up next; Enter on it writes nothing', async () => {
  const config = { version: 1, name: 'web', srcRoot: 'src', react: false };
  const input = { config, dirName: 'web', skip: ['perf.samples', 'perf.gate'] };
  /** @type {string[]} */
  const asked = [];
  const ask = async (/** @type {string} */ q) =>
    (asked.push(q), '');
  const given = await askPerson({ input, answers: { 'perf.probe': 'yes' }, ask, say: () => {} });
  const at = asked.findIndex((q) => q.startsWith(FOLLOW_UP));
  assert.equal(asked[at], `${FOLLOW_UP} [no]: `);
  assert.ok(asked[at + 1].startsWith('Approve a story'), 'the next question follows it');
  assert.deepEqual(resolveAnswers({ ...input, answers: given }).ops, []);
});
