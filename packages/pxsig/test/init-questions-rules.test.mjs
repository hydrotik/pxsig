/**
 * init/questions.mjs's shared rules, checked over existing configs × every question × (Enter, the
 * same answer, a new answer, a removal) × (with and without detected values) × (person, agent):
 * - Enter never touches a key the config has; on an absent key it writes the default shown, and
 *   only when that is not the built-in default (so with no detected values, nothing at all); a
 *   person and an agent make the same operations, nothing is refused, and a second Enter on the
 *   config it makes writes nothing;
 * The answers below are given to the config Enter makes (every default accepted):
 * - an answer equal to the config's setting writes nothing, and nothing is refused;
 * - a person's new answer writes only that question's keys, and the config it makes reads back as
 *   that answer; a removal only removes that question's keys, and only ones the config has;
 * - an agent's answer makes the person's operations, unless one touches a key the config has
 *   (refused: "already sets") or the answer is person-only (refused); a refusal writes nothing.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getPath, occupied, plan, QUESTIONS, resolveAnswers } from '../src/lib/init/questions.mjs';
import { detected } from './init-questions-fixture.mjs';

const WIDE = { capture: { widths: [390, 768, 1280] } };
const CONFIGS = [
  {},
  { srcRoot: 'src', text: true },
  { srcRoot: 'src', enforcement: { default: 'warn' } },
  { enforcement: { default: 'enforce', gates: { a11y: 'off', visual: 'warn' } } },
  { enforcement: {} },
  { enforcement: { default: 'warn', gates: { visual: 'enforce', a11y: 'warn' } } },
  { react: true },
  { react: false },
  { react: 'off' },
  { react: { compiler: 'babel', renders: true } },
  { react: { compiler: false } },
  { react: { lint: false } },
  { text: { ignore: ['.clock'] } },
  { text: 'off' },
  { a11y: false, perf: { probe: false, samples: 2, gate: { ci: 'fail' } } },
  { a11y: true, perf: { gate: { default: 'report', ci: 'warn', container: 'warn' } } },
  WIDE,
  { capture: { widths: [375, 1280] }, responsive: { defaultWidth: 1280 } },
  { ...WIDE, responsive: { defaultWidth: 390, reviewEveryWidth: true } },
  { ...WIDE, responsive: { defaultWidth: 768 }, suites: { responsive: { modes: ['dark'] } } },
  { capture: { widths: [390] }, suites: { responsive: { widths: [390], modes: 'all' } } },
  { responsive: { sweep: { hints: [] } }, storybook: { configDir: null } },
  { modes: { light: {}, dark: {} }, defaultMode: 'dark', approvals: { byStory: false } },
  {
    name: 'shop',
    label: 'Shop',
    srcRoot: 'lib',
    storybook: { url: 'http://localhost:7007', configDir: '.sb', staticDir: null },
    store: { layout: 'colocated' },
    modes: { light: { globals: 'theme:light' }, dark: { globals: 'theme:dark' } },
    capture: { widths: [1280, 390] },
    approvals: { byStory: true },
  },
];

/** New answers to try, first one that writes something wins. @type {Record<string, unknown[]>} */
const ALTS = {
  name: ['shop', 'web2'],
  label: ['Shop UI', 'Other UI'],
  srcRoot: ['app', 'lib'],
  'storybook.url': ['http://localhost:7007', 'http://localhost:6006'],
  'storybook.configDir': ['.sb', 'none'],
  'storybook.staticDir': ['dist-sb', 'none'],
  'store.layout': ['colocated', 'package'],
  modes: ['a=theme:a', 'light=theme:light,dark=theme:dark'],
  a11y: [false, true],
  text: [false, true],
  'react.compiler': ['babel', 'oxc', 'off', 'auto'],
  'capture.widths': ['360,1440', '390,768,1280'],
  'responsive.defaultWidth': ['mobile', 'desktop'],
  'responsive.reviewEveryWidth': [true, false],
  'suites.responsive.modes': ['all', 'default'],
  'responsive.sweep.hints': ['700,1000', 'none'],
  'perf.probe': [false, true],
  'perf.samples': [3, 0],
  'perf.gate': ['ci=fail', 'default=warn'],
  'approvals.byStory': [true, false],
  'enforcement.gates': ['visual', 'none', 'a11y,visual'],
};

/** The keys a question's answer may write (an answer to widths or modes also orders them). @type {Record<string, string[]>} */
const FAMILY = {
  'capture.widths': ['responsive.defaultWidth'],
  'responsive.defaultWidth': ['capture.widths'],
  modes: ['defaultMode'],
  'suites.responsive.modes': ['suites.responsive.widths'],
};

/** @param {string} q @param {string} key */
const mine = (q, key) => key === q || key.startsWith(`${q}.`) || (FAMILY[q] ?? []).includes(key);
/** @param {unknown} v */
const norm = (v) =>
  Array.isArray(v) && v.every((x) => typeof x === 'number') ? [...v].sort((a, b) => a - b) : v;

test('Enter, the same answer, a new answer and a removal follow the rules', () => {
  let checked = 0;
  for (const config of CONFIGS)
    for (const d of [undefined, detected]) {
      const where = `${JSON.stringify(config)}${d ? ' detected' : ''}`;
      const enter = resolveAnswers({ dirName: 'web', config, detected: d });
      const agentEnter = resolveAnswers({ dirName: 'web', config, detected: d, agent: true });
      assert.deepEqual(agentEnter.ops, enter.ops, where);
      assert.deepEqual([enter.refused, agentEnter.refused], [[], []], where);
      for (const o of enter.ops)
        assert.ok(!occupied(config, o.key), `${where}: Enter set ${o.key}`);
      if (!d) assert.deepEqual(enter.ops, [], where);
      const base = { dirName: 'web', config: enter.config, detected: d };
      assert.deepEqual(resolveAnswers(base).ops, [], `${where}: a second Enter`);
      for (const p of plan(base).questions) {
        if (p.applies === false || p.action) continue;
        const at = `${where} ${p.key}`;
        /** @param {unknown} answer @param {boolean} agent */
        const answer = (answer, agent) =>
          resolveAnswers({ ...base, agent, answers: { [p.key]: answer } });
        // the same answer
        if (p.set)
          for (const agent of [false, true]) {
            const r = answer(p.default === null ? 'none' : p.default, agent);
            assert.deepEqual([r.ops, r.refused], [[], []], `${at}: same`);
          }
        // a new answer
        const alts = p.key === 'defaultMode' ? /** @type {unknown[]} */ (p.choices) : ALTS[p.key];
        for (const alt of alts) {
          const person = answer(alt, false);
          if (!person.ops.length) continue;
          assert.deepEqual(person.refused, [], at);
          for (const o of person.ops) assert.ok(mine(p.key, o.key), `${at}: ${o.key}`);
          const back = plan({ dirName: 'web', config: person.config }).questions;
          const now = back.find((x) => x.key === p.key);
          assert.deepEqual(norm(now?.default), norm(person.values[p.key]), `${at}: reads back`);
          const agent = answer(alt, true);
          if (person.ops.some((o) => occupied(base.config, o.key))) {
            assert.match(agent.refused[0]?.say ?? '', /^the config already sets /, at);
            assert.deepEqual(agent.ops, [], at);
          } else if (agent.refused.length) {
            assert.equal(agent.refused[0].key, p.key, at);
            assert.ok(p.personOnlyWhen, `${at}: refused without a person-only rule`);
            assert.deepEqual(agent.ops, [], at);
          } else assert.deepEqual(agent.ops, person.ops, at);
          checked++;
          break;
        }
        // a removal
        const gone = answer(null, false);
        for (const o of gone.ops) {
          assert.equal(o.op, 'remove', at);
          assert.ok(mine(p.key, o.key) && occupied(base.config, o.key), `${at}: removes ${o.key}`);
        }
        const agentGone = answer(null, true);
        if (gone.ops.length) {
          assert.match(agentGone.refused[0]?.say ?? '', /remove .* from the config$/, at);
          assert.deepEqual(agentGone.ops, [], at);
        } else assert.deepEqual([agentGone.ops, agentGone.refused], [[], []], at);
      }
    }
  assert.ok(checked > 500, `only ${checked} new answers checked`);
  assert.ok(QUESTIONS.length > 20);
});

test('new widths on a config that shows 1280 first: Enter orders them, an answer too', () => {
  const config = {
    srcRoot: 'src',
    capture: { widths: [375, 1280] },
    responsive: { defaultWidth: 1280 },
  };
  const enter = resolveAnswers({
    dirName: 'web',
    config,
    answers: { 'capture.widths': '768,1440,375' },
  });
  assert.deepEqual(enter.config.capture, { widths: [1440, 768, 375] });
  assert.equal(getPath(enter.config, 'responsive.defaultWidth'), 1440);
  const answers = { 'capture.widths': '768,1440,375', 'responsive.defaultWidth': 'mobile' };
  const mobile = resolveAnswers({ dirName: 'web', config, answers });
  assert.deepEqual(mobile.config.capture, { widths: [375, 768, 1440] });
  assert.equal(getPath(mobile.config, 'responsive.defaultWidth'), 375);
});

test('a modes answer replaces the modes, and a default mode it drops is removed', () => {
  const config = { modes: { light: {}, dark: {} }, defaultMode: 'dark' };
  const r = resolveAnswers({
    dirName: 'web',
    config,
    answers: { modes: { a: { globals: 'theme:a' } } },
  });
  // the default mode it had is gone: the first mode is the default, with no key
  assert.deepEqual(r.config, { modes: { a: { globals: 'theme:a' } } });
});
