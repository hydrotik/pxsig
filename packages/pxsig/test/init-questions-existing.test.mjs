/** init/questions.mjs on an existing config: what an agent may change, and what Enter keeps. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getPath, mergePatch, plan, resolveAnswers } from '../src/lib/init/questions.mjs';
import { detected, run } from './init-questions-fixture.mjs';

test('an agent may not turn off reviewEveryWidth the config has on', () => {
  const config = { capture: { widths: [390, 1280] }, responsive: { reviewEveryWidth: true } };
  const off = run({ 'responsive.reviewEveryWidth': 'no' }, { agent: true, config });
  assert.equal(off.refused[0]?.key, 'responsive.reviewEveryWidth');
  assert.match(off.refused[0]?.say ?? '', /already sets/);
  assert.equal(getPath(off.patch, 'responsive.reviewEveryWidth'), undefined);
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

test('an agent on an existing config only adds missing keys; a changed one is refused', () => {
  const config = {
    srcRoot: 'src',
    modes: { light: {}, dark: {} },
    capture: { widths: [390, 1280] },
  };
  const r = run(
    { srcRoot: 'empty', modes: 'light', 'capture.widths': 'none', 'perf.samples': 1 },
    { agent: true, config }
  );
  assert.deepEqual(
    r.refused.map((x) => x.key),
    ['srcRoot', 'modes', 'capture.widths']
  );
  assert.match(
    r.refused[0].say,
    /^the config already sets srcRoot: ask your user to run: pxsig init --set srcRoot=empty in a terminal$/
  );
  assert.equal(r.patch.srcRoot, undefined);
  assert.equal(r.patch.modes, undefined);
  assert.equal(r.patch.capture, undefined);
  assert.equal(getPath(r.patch, 'perf.samples'), 1);
  assert.ok(!r.asked.includes('srcRoot'));
});

test("Enter keeps a config's widths, their order and the width shown first", () => {
  const set = { capture: { widths: [390, 768, 1280] }, responsive: { defaultWidth: 768 } };
  const keep = run({}, { config: set });
  assert.equal(keep.values['responsive.defaultWidth'], 'keep');
  assert.equal(keep.patch.capture, undefined);
  assert.equal(getPath(keep.patch, 'responsive.defaultWidth'), undefined);
  // no defaultWidth: the first width shows first, and Enter writes nothing
  const first = run({}, { config: { capture: { widths: [390, 768, 1280] } } });
  assert.equal(first.values['responsive.defaultWidth'], 'mobile');
  assert.equal(first.patch.capture, undefined);
  assert.equal(getPath(first.patch, 'responsive.defaultWidth'), undefined);
  const missing = run({}, { config: { capture: { widths: [390, 1280] } }, onlyMissing: true });
  assert.equal(getPath(missing.patch, 'responsive.defaultWidth'), undefined);
  // an answer writes only defaultWidth, never the config's order
  const desk = run({ 'responsive.defaultWidth': 'desktop' }, { config: set });
  assert.equal(desk.patch.capture, undefined);
  assert.equal(getPath(desk.patch, 'responsive.defaultWidth'), 1280);
});

test("themes 'all' leaves a configured suite's widths alone", () => {
  const config = { capture: { widths: [390, 1280] }, suites: { responsive: { widths: [390] } } };
  const r = run({ 'suites.responsive.modes': 'all' }, { config });
  assert.deepEqual(r.patch.suites, { responsive: { modes: 'all' } });
  assert.deepEqual(mergePatch(config, r.patch).suites, {
    responsive: { widths: [390], modes: 'all' },
  });
});

test('Enter keeps a text object as it is; no turns it off', () => {
  const config = { text: { ignore: ['.clock'] } };
  assert.equal(run({}, { config }).patch.text, undefined);
  assert.equal(run({ text: 'no' }, { config }).patch.text, false);
});

test('a gate taken off the warn list goes back to enforce', () => {
  const config = { enforcement: { gates: { visual: 'warn', a11y: 'warn', env: 'enforce' } } };
  const r = run({ 'enforcement.gates': 'a11y' }, { config });
  assert.deepEqual(r.patch.enforcement, { gates: { visual: 'enforce', a11y: 'warn' } });
  assert.deepEqual(getPath(mergePatch(config, r.patch), 'enforcement.gates'), {
    visual: 'enforce',
    a11y: 'warn',
    env: 'enforce',
  });
  const none = run(
    { 'enforcement.gates': 'none' },
    { config: { enforcement: { gates: { visual: 'warn' } } } }
  );
  assert.deepEqual(none.patch.enforcement, { gates: { visual: 'enforce' } });
});

test('react: false is a set compiler question: an agent cannot turn React back on', () => {
  for (const react of [false, 'off']) {
    const config = { srcRoot: 'src', react };
    const agent = run({ 'react.compiler': 'babel' }, { agent: true, config });
    assert.deepEqual(
      agent.refused.map((x) => x.key),
      ['react.compiler']
    );
    assert.equal(agent.patch.react, undefined);
    const enter = run({}, { config });
    assert.equal(enter.values['react.compiler'], 'off');
    assert.equal(enter.patch.react, undefined);
  }
  // a person may
  const p = run({ 'react.compiler': 'babel' }, { config: { react: false } });
  assert.deepEqual(p.patch.react, { compiler: 'babel' });
});

test("an agent's empty or unchanged answer to a set key is not refused; a change names its value", () => {
  const config = { srcRoot: 'src', text: 'off' };
  const same = run({ srcRoot: '', text: 'no' }, { agent: true, config });
  assert.deepEqual(same.refused, []);
  assert.equal(same.patch.srcRoot, undefined);
  assert.equal(same.patch.text, undefined);
  const changed = run({ srcRoot: 'lib' }, { agent: true, config });
  assert.equal(
    changed.refused[0]?.say,
    'the config already sets srcRoot: ask your user to run: pxsig init --set srcRoot=lib in a terminal'
  );
  // a person's Enter on text: 'off' writes nothing
  assert.equal(run({}, { config }).patch.text, undefined);
});

test('enforcement.default warn: its gates count as warned, and one taken off goes to enforce', () => {
  const config = { srcRoot: 'src', enforcement: { default: 'warn' } };
  const q = plan({ dirName: 'web', config }).questions.find((x) => x.key === 'enforcement.gates');
  assert.deepEqual(q?.default, ['visual', 'verify', 'env', 'doctor', 'stale']);
  const none = run({ 'enforcement.gates': 'none' }, { config });
  assert.deepEqual(getPath(mergePatch(config, none.patch), 'enforcement.gates'), {
    visual: 'enforce',
    verify: 'enforce',
    env: 'enforce',
    doctor: 'enforce',
    stale: 'enforce',
  });
  const one = run({ 'enforcement.gates': 'visual' }, { config });
  assert.equal(getPath(one.patch, 'enforcement.gates.visual'), 'warn');
  assert.equal(getPath(one.patch, 'enforcement.gates.stale'), 'enforce');
});

test('react.compiler true/false in the config reads as auto/off', () => {
  const config = { srcRoot: 'src', react: { compiler: false } };
  const r = run({ 'react.compiler': 'off' }, { agent: true, config });
  assert.deepEqual(r.refused, []);
  assert.equal(r.patch.react, undefined);
  const q = plan({ dirName: 'web', config: { react: { compiler: true } } }).questions;
  assert.equal(q.find((x) => x.key === 'react.compiler')?.default, 'auto');
  // an explicit answer that means what the config says writes nothing
  assert.equal(
    run({ 'react.compiler': 'auto' }, { config: { react: true } }).patch.react,
    undefined
  );
});

test('Enter on every question writes nothing a config already sets', () => {
  const corpus = [
    { srcRoot: 'src', enforcement: { default: 'warn' } },
    { srcRoot: 'src', enforcement: { default: 'enforce', gates: { a11y: 'off', visual: 'warn' } } },
    { srcRoot: 'src', react: true },
    { srcRoot: 'src', react: false },
    { srcRoot: 'src', react: 'off' },
    { srcRoot: 'src', react: { compiler: 'babel', renders: true } },
    { srcRoot: 'src', react: { compiler: false } },
    { srcRoot: 'src', text: { ignore: ['.clock'] } },
    { srcRoot: 'src', text: 'off' },
    { srcRoot: 'src', a11y: false, perf: { probe: false, samples: 2, gate: { ci: 'fail' } } },
    { srcRoot: 'lib', capture: { widths: [390, 768, 1280] } },
    {
      name: 'shop',
      label: 'Shop',
      srcRoot: 'src',
      storybook: { url: 'http://localhost:7007', configDir: '.sb', staticDir: null },
      store: { layout: 'colocated' },
      modes: { light: { globals: 'theme:light' }, dark: { globals: 'theme:dark' } },
      defaultMode: 'dark',
      capture: { widths: [1280, 390] },
      responsive: { defaultWidth: 768, reviewEveryWidth: true, sweep: { hints: [700] } },
      suites: { responsive: { widths: [390], modes: ['dark'] } },
      approvals: { byStory: true },
    },
  ];
  for (const config of corpus) {
    const r = resolveAnswers({ dirName: 'web', config });
    assert.deepEqual(r.patch, {}, JSON.stringify(config));
  }
});
