/**
 * init/questions.mjs against an oracle written here, apart from the code: for every config below,
 * every question that applies, and Enter (with and without detected values), the same answer, each
 * new answer and a removal, for a person and an agent, the operations must be exactly the ones the
 * oracle expects (the empty list included), and an agent's refusals exactly the ones it expects:
 * - Enter: on a key the config has, nothing; on an absent key, the default shown when it is not
 *   the built-in and leaves the config's other keys valid. Never refused. With the widths
 *   `undecided`, Enter writes no widths and no order for them.
 * - The same answer: nothing. A person's new answer: exactly that setting (new widths ordered
 *   desktop first, modes that drop the default mode remove it). A removal: the keys the config has.
 * - An agent: the person's operations, unless one of them, or a key its follow-up would change, is
 *   in the config ("already sets"), or the answer is person-only; a refusal writes nothing.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plan, resolveAnswers } from '../src/lib/init/questions.mjs';
import { detected } from './init-questions-fixture.mjs';

/** @typedef {Record<string, any>} Obj */
const W3 = { capture: { widths: [390, 768, 1280] } };
/** @type {Obj[]} */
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
  W3,
  { capture: { widths: [375, 1280] }, responsive: { defaultWidth: 1280 } },
  { ...W3, responsive: { defaultWidth: 390, reviewEveryWidth: true } },
  { ...W3, responsive: { defaultWidth: 768 }, suites: { responsive: { modes: ['dark'] } } },
  { capture: { widths: [390] }, suites: { responsive: { widths: [390], modes: 'all' } } },
  { responsive: { sweep: { hints: [] } }, storybook: { configDir: null } },
  { modes: { light: {}, dark: {} }, defaultMode: 'dark', approvals: { byStory: false } },
  { srcRoot: 'src', responsive: { defaultWidth: 390 } },
  { responsive: { defaultWidth: 375 } },
  { srcRoot: 'src', defaultMode: 'dark' },
  { defaultMode: 'x' },
  { capture: {}, responsive: { defaultWidth: null } },
  // not what the schema accepts: a default mode that is not text
  { defaultMode: 5 },
  // not what the schema accepts: a value that is not an object where one is expected
  { storybook: 'x' },
  { responsive: false, capture: {} },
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

// --- the oracle ---
const GATES = ['visual', 'a11y', 'verify', 'env', 'doctor', 'stale'];
const LEVELS = ['off', 'report', 'warn', 'fail'];
const ONE_MODE = { default: { globals: '', colorScheme: 'light' } };
const isObj = (/** @type {unknown} */ v) => v != null && typeof v === 'object' && !Array.isArray(v);
/** @param {Obj} o @param {string} k @returns {any} */
const get = (o, k) =>
  k.split('.').reduce((/** @type {any} */ x, p) => (isObj(x) ? x[p] : undefined), o);
const has = (/** @type {Obj} */ C, /** @type {string} */ k) => get(C, k) !== undefined;
/** A set would replace the key, or a value at a parent of it. @param {Obj} C @param {string} k */
const held = (C, k) => {
  let o = /** @type {any} */ (C);
  for (const p of k.split('.')) {
    if (!isObj(o)) return o !== undefined;
    o = o[p];
  }
  return o !== undefined;
};
const eq = (/** @type {unknown} */ a, /** @type {unknown} */ b) =>
  JSON.stringify(a) === JSON.stringify(b);
const gateNow = (/** @type {Obj} */ C) => ({
  default: 'report',
  ci: 'warn',
  container: 'warn',
  ...C.perf?.gate,
});
const warned = (/** @type {Obj} */ C) =>
  GATES.filter(
    (k) =>
      (C.enforcement?.gates?.[k] ?? (k === 'a11y' ? undefined : C.enforcement?.default)) === 'warn'
  );
const modesIn = (/** @type {Obj} */ C) => C.modes ?? ONE_MODE;
const widths = (/** @type {Obj} */ C) => /** @type {number[]} */ (get(C, 'capture.widths') ?? []);

/** The answer the config gives a question now, or undefined. @param {string} key @param {Obj} C */
function current(key, C) {
  if (key === 'text') return C.text == null ? undefined : C.text !== false && C.text !== 'off';
  if (key === 'react.compiler') {
    const v = get(C, 'react.compiler');
    if (C.react === false || C.react === 'off' || v === false) return 'off';
    return v === true || (v == null && C.react === true) ? 'auto' : v;
  }
  if (key === 'perf.gate') return has(C, 'perf.gate') ? gateNow(C) : undefined;
  if (key === 'enforcement.gates') return C.enforcement == null ? undefined : warned(C);
  if (key === 'defaultMode') {
    const d = C.defaultMode;
    return typeof d === 'string' && (d in modesIn(C) || C.modes == null) ? d : undefined;
  }
  if (key === 'responsive.defaultWidth') {
    const w = widths(C);
    if (!w.length) return undefined;
    const first = get(C, 'responsive.defaultWidth') ?? w[0];
    return first === Math.min(...w) ? 'mobile' : first === Math.max(...w) ? 'desktop' : 'keep';
  }
  return get(C, key);
}

const set = (/** @type {string} */ key, /** @type {unknown} */ value) => ({
  op: 'set',
  key,
  value,
});
const remove = (/** @type {string} */ key) => ({ op: 'remove', key });
const REMOVE = Symbol('remove');

/** A person's operations, by key. @param {string} key @param {unknown} v @param {Obj} C @returns {Obj} */
function personOps(key, v, C) {
  if (v === REMOVE) {
    const k = key === 'react.compiler' && !isObj(C.react) ? 'react' : key;
    if (!has(C, k)) return {};
    // modes back to the built-in one drop a default mode that names another
    const drops = key === 'modes' && C.defaultMode != null && !(C.defaultMode in ONE_MODE);
    return { [k]: remove(k), ...(drops ? { defaultMode: remove('defaultMode') } : {}) };
  }
  if (eq(v, current(key, C))) return {};
  const a = /** @type {any} */ (v);
  const listOrRemove = () =>
    a.length ? { [key]: set(key, a) } : has(C, key) ? { [key]: remove(key) } : {};
  switch (key) {
    case 'capture.widths': {
      if (!a.length) return listOrRemove();
      // the follow-up never writes under a value that is not an object
      if (held(C, 'responsive.defaultWidth') && !has(C, 'responsive.defaultWidth'))
        return { [key]: set(key, a) };
      const desc = [...a].sort((x, y) => y - x);
      return {
        [key]: set(key, desc),
        'responsive.defaultWidth': set('responsive.defaultWidth', desc[0]),
      };
    }
    case 'responsive.sweep.hints':
      return listOrRemove();
    case 'responsive.defaultWidth': {
      const w = widths(C);
      const target = a === 'mobile' ? Math.min(...w) : Math.max(...w);
      const shows = get(C, key) ?? w[0];
      return a === 'keep' || shows === target ? {} : { [key]: set(key, target) };
    }
    case 'modes':
      return {
        modes: set('modes', a),
        ...(C.defaultMode != null && !(C.defaultMode in a)
          ? { defaultMode: remove('defaultMode') }
          : {}),
      };
    case 'defaultMode':
      if (a !== Object.keys(modesIn(C))[0]) return { [key]: set(key, a) };
      return has(C, key) ? { [key]: remove(key) } : {};
    case 'suites.responsive.modes':
      if (a === 'default') return has(C, key) ? { [key]: remove(key) } : {};
      return {
        ...(has(C, 'suites.responsive')
          ? {}
          : { 'suites.responsive.widths': set('suites.responsive.widths', true) }),
        [key]: set(key, a),
      };
    case 'enforcement.gates': {
      /** @type {Obj} */
      const gates = { ...C.enforcement?.gates };
      for (const g of GATES)
        if (a.includes(g)) gates[g] = 'warn';
        else if (warned(C).includes(g)) gates[g] = 'enforce';
      return { [key]: set(key, gates) };
    }
    default:
      return { [key]: set(key, a) };
  }
}

/** Whether only a person may give the answer. @param {string} key @param {any} v @param {Obj} C */
function personOnly(key, v, C) {
  const rank = (/** @type {unknown} */ l) => LEVELS.indexOf(String(l));
  if (['a11y', 'perf.probe', 'text'].includes(key))
    return v === false && ![false, 'off'].includes(get(C, key));
  if (key === 'perf.gate')
    return ['default', 'ci', 'container'].some((e) => rank(v[e]) < rank(gateNow(C)[e]));
  if (key === 'approvals.byStory') return v !== (get(C, key) ?? false);
  if (key === 'enforcement.gates')
    return v.some((/** @type {string} */ g) => !warned(C).includes(g));
  if (key === 'responsive.reviewEveryWidth') return v === false && get(C, key) === true;
  return false;
}

/** The keys an answer's follow-up would change. @param {string} key @param {any} v @param {Obj} C */
function follows(key, v, C) {
  if (key === 'capture.widths' && has(C, 'responsive.defaultWidth'))
    return ['responsive.defaultWidth'];
  if (key === 'modes' && C.defaultMode != null && !(C.defaultMode in v)) return ['defaultMode'];
  return [];
}

/** Enter on every question with the fixture's detected values. @param {Obj} C @returns {Obj} */
function enterOps(C) {
  /** @type {Obj} */
  const ops = {};
  // a key is free when nothing in the config is at it or above it
  const free = (/** @type {string} */ k) => !held(C, k);
  if (free('srcRoot')) ops.srcRoot = set('srcRoot', 'lib');
  if (free('storybook.configDir'))
    ops['storybook.configDir'] = set('storybook.configDir', '.storybook');
  if (free('modes') && (C.defaultMode == null || C.defaultMode in detected.modes))
    ops.modes = set('modes', detected.modes);
  const dw = get(C, 'responsive.defaultWidth');
  const s = detected.widths.suggestion;
  if (free('capture.widths') && (dw == null || s.includes(dw))) {
    const order = dw == null && free('responsive.defaultWidth');
    const w = order ? [...s].sort((x, y) => y - x) : s;
    ops['capture.widths'] = set('capture.widths', w);
    if (order) ops['responsive.defaultWidth'] = set('responsive.defaultWidth', w[0]);
  }
  if (free('responsive.sweep.hints'))
    ops['responsive.sweep.hints'] = set('responsive.sweep.hints', [640, 1024]);
  return ops;
}

/** The built-in default of each question. @param {string} key @param {Obj} C */
function builtIn(key, C) {
  /** @type {Obj} */
  const B = {
    name: 'web',
    label: C.name ?? 'web',
    srcRoot: 'src',
    'storybook.url': 'http://localhost:6006',
    'storybook.configDir': null,
    'storybook.staticDir': null,
    'store.layout': 'package',
    modes: ONE_MODE,
    defaultMode: Object.keys(modesIn(C))[0],
    a11y: true,
    text: true,
    'react.compiler': 'auto',
    'capture.widths': [],
    'responsive.defaultWidth': 'desktop',
    'responsive.reviewEveryWidth': false,
    'suites.responsive.modes': 'default',
    'responsive.sweep.hints': [],
    'perf.probe': true,
    'perf.samples': 0,
    'perf.gate': gateNow({}),
    'approvals.byStory': false,
    'enforcement.gates': [],
    assistant: false,
  };
  return B[key];
}
const WIDTH_QUESTIONS = [
  'responsive.defaultWidth',
  'responsive.reviewEveryWidth',
  'suites.responsive.modes',
];
/** What the plan shows for a question: whether it applies, and its default. @param {string} key @param {Obj} C */
const shownOf = (key, C) => ({
  applies: !WIDTH_QUESTIONS.includes(key) || widths(C).length > 0,
  default: norm(current(key, C) ?? builtIn(key, C)),
});
/** The config with set operations applied (the oracle's own). @param {Obj} C @param {Obj} ops */
function applied(C, ops) {
  const out = structuredClone(C);
  for (const o of Object.values(ops)) {
    const path = o.key.split('.');
    const last = path.pop();
    let at = out;
    for (const k of path) at = isObj(at[k]) ? at[k] : (at[k] = {});
    at[last] = o.value;
  }
  return out;
}
/** @param {unknown} v */
const norm = (v) =>
  Array.isArray(v) && v.every((x) => typeof x === 'number') ? [...v].sort((a, b) => a - b) : v;

/** @param {unknown[]} xs @returns {() => [unknown, unknown][]} */
const as =
  (...xs) =>
  () =>
    xs.map((x) => [x, x]);
/** New answers: [the answer given, the value it means on C]. @type {Record<string, (C: Obj) => [unknown, unknown][]>} */
const ALTS = {
  name: as('shop'),
  label: as('Shop UI'),
  srcRoot: as('app', 'lib'),
  'storybook.url': as('http://localhost:7007', 'http://localhost:6006'),
  'storybook.configDir': () => [
    ['.sb', '.sb'],
    ['none', null],
  ],
  'storybook.staticDir': () => [
    ['dist-sb', 'dist-sb'],
    ['none', null],
  ],
  'store.layout': as('colocated', 'package'),
  modes: as({ a: { globals: 'theme:a' } }, { light: {}, dark: {} }),
  defaultMode: (C) => Object.keys(modesIn(C)).map((m) => [m, m]),
  a11y: as(false, true),
  text: as(false, true),
  'react.compiler': as('babel', 'off', 'auto'),
  'capture.widths': as([360, 1440], [390, 768, 1280], []),
  'responsive.defaultWidth': as('mobile', 'desktop', 'keep'),
  'responsive.reviewEveryWidth': as(true, false),
  'suites.responsive.modes': as('all', 'default', ['dark']),
  'responsive.sweep.hints': as([700, 1000], []),
  'perf.probe': as(false, true),
  'perf.samples': as(3, 0),
  'perf.gate': (C) =>
    [{ ci: 'fail' }, { ci: 'off' }, { default: 'warn' }].map((g) => [g, { ...gateNow(C), ...g }]),
  'approvals.byStory': as(true, false),
  'enforcement.gates': as(['visual'], [], ['visual', 'a11y']),
};

/** The operations by key; one operation per key. @param {{ key: string }[]} ops */
const byKey = (ops) => {
  assert.equal(new Set(ops.map((o) => o.key)).size, ops.length, 'one operation per key');
  return Object.fromEntries(ops.map((o) => [o.key, o]));
};

test('every config, question, answer and role: exactly the operations and refusals expected', () => {
  const tally = { cases: 0, written: 0, held: 0, personOnly: 0 };
  /** @type {Set<string>} */
  const personOnlySeen = new Set();
  for (const C of CONFIGS) {
    const at = JSON.stringify(C);
    for (const agent of [false, true]) {
      const none = resolveAnswers({ dirName: 'web', config: C, agent });
      assert.deepEqual([none.ops, none.refused], [[], []], `${at}: Enter`);
      const d = resolveAnswers({ dirName: 'web', config: C, detected, agent });
      assert.deepEqual(byKey(d.ops), enterOps(C), `${at}: Enter, detected`);
      assert.deepEqual(d.refused, [], `${at}: Enter, detected`);
      // widths left undecided: Enter writes no widths, nor the order they would bring; the rest
      // as before, and still never refused
      const u = resolveAnswers({
        dirName: 'web',
        config: C,
        detected,
        agent,
        undecided: ['capture.widths'],
      });
      const { 'capture.widths': _w, 'responsive.defaultWidth': _dw, ...rest } = enterOps(C);
      assert.deepEqual(byKey(u.ops), rest, `${at}: Enter, detected, widths undecided`);
      assert.deepEqual(u.refused, [], `${at}: Enter, detected, widths undecided`);
      // the defaults shown with detected values are what Enter leaves, and so is each answer
      // Enter reports (but for a defaultWidth under `responsive: false`, which Enter cannot write)
      if (C.responsive === false) continue;
      const A = applied(C, enterOps(C));
      for (const p of plan({ dirName: 'web', config: C, detected }).questions) {
        const want = shownOf(p.key, A);
        assert.deepEqual(
          { applies: p.applies !== false, default: norm(p.default) },
          want,
          `${at} ${p.key}: shown, detected`
        );
        if (want.applies && !p.action)
          assert.deepEqual(norm(d.values[p.key]), want.default, `${at} ${p.key}: values`);
      }
    }
    for (const p of plan({ dirName: 'web', config: C }).questions) {
      assert.deepEqual(
        { applies: p.applies !== false, default: norm(p.default), set: p.set },
        { ...shownOf(p.key, C), set: !p.action && current(p.key, C) !== undefined },
        `${at} ${p.key}: shown`
      );
      if (p.applies === false || p.action) continue;
      /** @type {[unknown, unknown][]} */
      const answers = [...ALTS[p.key](C), [null, REMOVE]];
      if (p.set) answers.push([p.default === null ? 'none' : p.default, p.default]);
      for (const [given, v] of answers) {
        const where = `${at} ${p.key}=${JSON.stringify(given)}`;
        const want = personOps(p.key, v, C);
        const writes = Object.keys(want);
        const ask = { dirName: 'web', config: C, answers: { [p.key]: given } };
        const person = resolveAnswers(ask);
        assert.deepEqual(byKey(person.ops), want, `${where}: person`);
        assert.deepEqual(person.refused, [], `${where}: person`);
        const agent = resolveAnswers({ ...ask, agent: true });
        const touched =
          writes.length && v !== REMOVE ? [...writes, ...follows(p.key, v, C)] : writes;
        const isHeld = touched.some((k) => held(C, k));
        const isOnly = !isHeld && writes.length > 0 && v !== REMOVE && personOnly(p.key, v, C);
        if (isHeld || isOnly) {
          assert.deepEqual(agent.ops, [], `${where}: agent refused`);
          assert.equal(agent.refused.length, 1, `${where}: agent refused`);
          const say = isHeld
            ? 'the config already sets '
            : `ask your user to run: pxsig init --set ${p.key}=`;
          assert.ok(agent.refused[0].say.startsWith(say), `${where}: ${agent.refused[0].say}`);
          tally[isHeld ? 'held' : 'personOnly']++;
          if (isOnly) personOnlySeen.add(p.key);
        } else assert.deepEqual([agent.ops, agent.refused], [person.ops, []], `${where}: agent`);
        if (writes.length) tally.written++;
        tally.cases++;
      }
    }
  }
  assert.deepEqual(
    [...personOnlySeen].sort(),
    ['a11y', 'approvals.byStory', 'enforcement.gates', 'perf.gate', 'perf.probe', 'text'],
    'each person-only rule refuses on its own somewhere'
  );
  assert.ok(
    tally.cases > 1500 && tally.written > 900 && tally.held > 100 && tally.personOnly > 100,
    JSON.stringify(tally)
  );
});

test('new widths on a config that shows 1280 first: Enter orders them, an answer too', () => {
  const config = {
    srcRoot: 'src',
    capture: { widths: [375, 1280] },
    responsive: { defaultWidth: 1280 },
  };
  const answers = { 'capture.widths': '768,1440,375' };
  const enter = resolveAnswers({ dirName: 'web', config, answers });
  assert.deepEqual(enter.config.capture, { widths: [1440, 768, 375] });
  assert.equal(get(enter.config, 'responsive.defaultWidth'), 1440);
  const mobile = resolveAnswers({
    dirName: 'web',
    config,
    answers: { ...answers, 'responsive.defaultWidth': 'mobile' },
  });
  assert.deepEqual(mobile.config.capture, { widths: [375, 768, 1440] });
  assert.equal(get(mobile.config, 'responsive.defaultWidth'), 375);
});

test('an agent answer whose follow-up needs a person is refused whole', () => {
  const w = resolveAnswers({
    dirName: 'web',
    agent: true,
    config: { responsive: { defaultWidth: 375 } },
    answers: { 'capture.widths': '390,1280' },
  });
  assert.deepEqual(w.ops, []);
  assert.match(w.refused[0].say, /^the config already sets responsive\.defaultWidth: /);
  const m = resolveAnswers({
    dirName: 'web',
    agent: true,
    config: { defaultMode: 'dark' },
    answers: { modes: 'light=theme:light' },
  });
  assert.deepEqual(m.ops, []);
  assert.match(m.refused[0].say, /^the config already sets defaultMode: /);
});
