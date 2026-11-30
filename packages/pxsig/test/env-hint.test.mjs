// The env-mismatch setup warning names the re-take that works for the project: `pxsig check
// --update --kind environment` for stories, the pxsig repository's screens script for its own
// screens (a `dashboard-screens` project, which `pxsig check` refuses).
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { envProblems } from '../src/lib/integrity/problems.mjs';
import { SCREENS } from '../src/lib/source.mjs';

const report = /** @type {any} */ ({
  summary: { envMismatch: 7, envFields: ['browser.launchArgs none→--disable-lcd-text'] },
});
const ctx = (/** @type {string} */ source) => /** @type {any} */ ({ source, integrity: {} });

test('a story project is told to re-take with pxsig check, as before', () => {
  const [p] = envProblems(report, ctx('storybook'));
  assert.equal(p.code, 'env-mismatch');
  assert.match(
    p.reason,
    /re-take them there \(`pxsig check --full --update --kind environment`\); `--strict-env` refuses/
  );
  assert.doesNotMatch(p.reason, /screens:check/);
});

test("pxsig's own screens are told to re-take with the screens script, never pxsig check", () => {
  const [p] = envProblems(report, ctx(SCREENS));
  assert.match(p.reason, /^7 entries were rendered in a different environment/);
  assert.match(p.reason, /pnpm screens:check --update --kind environment/);
  assert.match(p.reason, /PXSIG_LIVE_BIN=/);
  assert.match(p.reason, /--project plain/);
  assert.doesNotMatch(p.reason, /pxsig check/);
});
