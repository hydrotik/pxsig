/**
 * init's "Performance probe" question against what a run does (lib/react/config.mjs
 * `reactSettings`): the default it shows is the probe as a run reads it, `react.renders` (its older
 * name) and `react: false` included, and the person-only rule follows that value.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plan, resolveAnswers } from '../src/lib/init/questions.mjs';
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
