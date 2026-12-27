/**
 * names.test.mjs — state names, mode names and actions not of their form (lib/names.mjs): what is
 * flagged and the line that names it, the SetupError that refuses them, and `name-invalid` in the
 * ledger `pxsig doctor` reports for a manifest that holds one (an error at least).
 *
 *   node --test packages/pxsig/test/names.test.mjs
 */
// test-layer: process — the ledger's setup list is assembled in reconcile, which asks git whether
// the store's reports/ is ignored (decisionProblems); the names themselves are tested in process.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { reconcile } from '../src/lib/integrity.mjs';
import { nameProblems } from '../src/lib/integrity/names.mjs';
import { ACTIONS, badNameLines, invalidNames, refuseInvalidNames } from '../src/lib/names.mjs';
import { SetupError } from '../src/lib/workspace.mjs';
import { fixture } from './fixture.mjs';

test('invalidNames: each bad state name, mode name and action once, with a story that uses it', () => {
  const entries = [
    { id: 'a--b', story: 'a--b', state: null, mode: 'dark' },
    { id: 'a--b__hover', story: 'a--b', state: 'hover', interaction: { action: 'hover' } },
    { id: 'a--b__Open Menu', story: 'a--b', state: 'Open Menu', interaction: { action: 'click' } },
    { id: 'c--d__Open Menu', story: 'c--d', state: 'Open Menu', interaction: { action: 'click' } },
    { id: 'c--d__dbl', story: 'c--d', state: 'dbl', interaction: { action: 'dblclick' } },
    { id: 'c--d__wait', story: 'c--d', state: 'wait', interaction: {} },
    { id: 'c--d@High_Contrast', story: 'c--d', mode: 'High_Contrast' },
    { id: 'c--d@Light', story: 'c--d', mode: 'Light' },
  ];
  const bad = invalidNames({ entries, defaultMode: 'dark' });
  assert.deepEqual(bad, [
    { what: 'state', name: 'Open Menu', story: 'a--b' },
    { what: 'action', name: 'dblclick', story: 'c--d' },
    { what: 'mode', name: 'High_Contrast', story: 'c--d' },
    { what: 'mode', name: 'Light', story: 'c--d' },
  ]);
  const lines = badNameLines(bad);
  assert.equal(
    lines[3],
    'mode name "Light" (c--d) is not lower-case letters, digits and hyphens, so its entry ids are not of the form pxsig_entry, pxsig_review and rejection packets take'
  );
  assert.equal(
    lines[1],
    `action "dblclick" (c--d) is not one pxsig performs, so the state would be captured with no interaction: use ${ACTIONS.join(', ')}`
  );
  assert.deepEqual(invalidNames({ entries: entries.slice(0, 2), defaultMode: 'dark' }), []);
});

test('refuseInvalidNames: a SetupError naming every bad name, singular for one; nothing for good names', () => {
  /** @param {Parameters<typeof refuseInvalidNames>[0]['entries']} entries */
  const thrown = (entries) => {
    try {
      refuseInvalidNames({ entries });
    } catch (e) {
      return e;
    }
    return null;
  };
  const good = [
    { id: 'a--b__hover', story: 'a--b', state: 'hover', interaction: { action: 'hover' } },
  ];
  assert.equal(thrown(good), null);
  const one = [{ id: 'a--b__Open', story: 'a--b', state: 'Open' }];
  const e1 = thrown(one);
  assert.ok(e1 instanceof SetupError);
  assert.match(
    e1.message,
    /^1 name is not of the form pxsig expects, so no entry is written: state name "Open" \(a--b\) /
  );
  const e4 = thrown([
    ...one,
    { id: 'c--d__dbl', story: 'c--d', state: 'dbl', interaction: { action: 'dblclick' } },
    { id: 'c--d@Light', story: 'c--d', mode: 'Light' },
    { id: 'e--f@High_Contrast', story: 'e--f', mode: 'High_Contrast' },
  ]);
  assert.ok(e4 instanceof SetupError);
  assert.match(e4.message, /^4 names are not of the form/);
  // Every name, not the first three only: each one is to be renamed.
  assert.match(e4.message, /mode name "High_Contrast" \(e--f\)/);
  assert.match(e4.message, /action "dblclick" \(c--d\)/);
});

test('invalidNames: the default mode is not flagged, whatever its name', () => {
  // The default mode is never `@<mode>` in an id (lib/manifest.mjs keyOf), whatever its name.
  const entries = [
    { id: 'a--b', story: 'a--b', state: null, mode: 'Dark' },
    { id: 'a--b@light', story: 'a--b', state: null, mode: 'light' },
  ];
  assert.deepEqual(invalidNames({ entries, defaultMode: 'Dark' }), []);
  // Without a default mode named, a mode an entry carries counts.
  assert.deepEqual(invalidNames({ entries }), [{ what: 'mode', name: 'Dark', story: 'a--b' }]);
});

test('invalidNames: a width entry names its mode, the default mode too, so it is flagged', () => {
  const entries = [{ id: 'a--b@Dark-390', story: 'a--b', state: null, mode: 'Dark', width: 390 }];
  assert.deepEqual(invalidNames({ entries, defaultMode: 'Dark' }), [
    { what: 'mode', name: 'Dark', story: 'a--b' },
  ]);
});

test('name-invalid: an error in the ledger naming the first three, singular for one; integrity.severity cannot lower it', async (t) => {
  const f = fixture({ withSigs: false, t });
  assert.deepEqual(nameProblems(f.ctx), [], 'the fixture names are of their form');
  const path = join(f.px, 'manifest.json');
  const m = JSON.parse(readFileSync(path, 'utf8'));
  m.stories.push({
    ...m.stories[0],
    id: `${m.stories[0].id}__Big Hover`,
    state: 'Big Hover',
    interaction: { name: 'Big Hover', action: 'wiggle' },
  });
  writeFileSync(path, JSON.stringify(m));
  const [p] = nameProblems(f.ctx);
  assert.equal(p.code, 'name-invalid');
  assert.equal(p.severity, 'error');
  assert.equal(p.count, 2);
  assert.match(
    p.reason,
    /^2 names are not of the form pxsig expects \(rename such states and modes, fix such actions, then run pxsig manifest\): state name "Big Hover" \(/
  );
  assert.match(p.reason, /; action "wiggle" \(/);
  assert.doesNotMatch(p.reason, /…/, 'two names: no ellipsis');
  // A third and a fourth: the reason names the first three, then "; …".
  for (const st of ['Third State', 'Fourth State'])
    m.stories.push({ ...m.stories[0], id: `${m.stories[0].id}__${st}`, state: st });
  writeFileSync(path, JSON.stringify(m));
  const [four] = nameProblems(f.ctx);
  assert.equal(four.count, 4);
  assert.match(four.reason, /^4 names are not of the form/);
  assert.match(four.reason, /state name "Third State" \(/);
  assert.doesNotMatch(four.reason, /Fourth State/);
  assert.match(four.reason, /; …$/);
  assert.doesNotMatch(four.reason, /not applied/);
  const lowered = nameProblems(
    /** @type {any} */ ({ ...f.ctx, integrity: { severity: { 'name-invalid': 'warn' } } })
  );
  assert.equal(lowered[0].severity, 'error');
  assert.match(
    lowered[0].reason,
    /integrity\.severity sets name-invalid to "warn", which is not applied: it is an error$/
  );
  // One name: singular.
  m.stories = m.stories.filter((/** @type {{ state?: string }} */ e) => e.state !== 'Big Hover');
  m.stories = m.stories.filter(
    (/** @type {{ state?: string }} */ e) => !(e.state ?? '').endsWith('State')
  );
  m.stories.push({ ...m.stories[0], id: `${m.stories[0].id}__Solo State`, state: 'Solo State' });
  writeFileSync(path, JSON.stringify(m));
  assert.match(nameProblems(f.ctx)[0].reason, /^1 name is not of the form pxsig expects \(/);
  // The ledger `pxsig doctor` reports carries it among the setup problems.
  const led = await reconcile(f.ctx, { index: f.index, affected: f.affected });
  assert.equal(led.setup.find((x) => x.code === 'name-invalid')?.severity, 'error');
});
