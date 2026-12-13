// check-github-settings.mjs: infra/github's list is ci.yml's plus screens, and drift is named.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { EXPECTED, drift } from './check-github-settings.mjs';
import { REQUIRED } from './required-checks.mjs';

/** @param {string[]} names */
const ruleset = (names) => ({
  rules: [
    { type: 'deletion' },
    {
      type: 'required_status_checks',
      parameters: {
        required_status_checks: names.map((context) => ({ context, integration_id: 15368 })),
      },
    },
  ],
});

test('infra/github requires every REQUIRED check, plus Dashboard screens, each once', () => {
  assert.deepEqual([...EXPECTED].sort(), [...REQUIRED, 'Dashboard screens'].sort());
  assert.equal(new Set(EXPECTED).size, EXPECTED.length);
});

test('a ruleset with the same checks, in any order, has no drift', () => {
  assert.deepEqual(drift(ruleset([...EXPECTED].reverse())), { missing: [], extra: [] });
});

test('a check the ruleset lacks and one it adds are both named', () => {
  const live = EXPECTED.filter((n) => n !== 'Clean repository').concat('Lint');
  assert.deepEqual(drift(ruleset(live)), { missing: ['Clean repository'], extra: ['Lint'] });
});

test('a ruleset with no status-check rule lacks every check', () => {
  assert.deepEqual(drift({ rules: [{ type: 'deletion' }] }).missing, EXPECTED);
});
