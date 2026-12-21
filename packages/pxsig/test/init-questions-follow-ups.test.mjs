/**
 * init's follow-up questions, by example: the questions an earlier answer makes necessary (new
 * widths bring their order, new modes a default mode) and an agent's answer whose follow-up would
 * change a key the config sets. The rules in general: init-questions-rules.test.mjs.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getPath, resolveAnswers } from '../src/lib/init/questions.mjs';

test('new widths on a config that shows 1280 first: Enter orders them, an answer too', () => {
  const config = {
    srcRoot: 'src',
    capture: { widths: [375, 1280] },
    responsive: { defaultWidth: 1280 },
  };
  const answers = { 'capture.widths': '768,1440,375' };
  const enter = resolveAnswers({ dirName: 'web', config, answers });
  assert.deepEqual(enter.config.capture, { widths: [1440, 768, 375] });
  assert.equal(getPath(enter.config, 'responsive.defaultWidth'), 1440);
  const mobile = resolveAnswers({
    dirName: 'web',
    config,
    answers: { ...answers, 'responsive.defaultWidth': 'mobile' },
  });
  assert.deepEqual(mobile.config.capture, { widths: [375, 768, 1440] });
  assert.equal(getPath(mobile.config, 'responsive.defaultWidth'), 375);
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
