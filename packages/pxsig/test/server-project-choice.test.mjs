/**
 * server-project-choice.test.mjs — the project a server request means (serve/projects.mjs
 * `stateFor`): named, the only one, or the one owning the entry or story id (in its manifest or a
 * suite's). With several projects and none of those, the request is refused: the server never
 * picks one, for a read or a write (a bare `/report/` is opened on the first project by the
 * dashboard, which names it in the URL).
 *
 *   node --test packages/pxsig/test/server-project-choice.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { stateFor } from '../src/serve/projects.mjs';
/** @import { ServeContext } from '../src/types/serve.js' */

/** A project with no suites (serve/suites.mjs reads its config and store). */
/** @param {string} name @param {string[]} ids */
const state = (name, ids) => ({
  name,
  manifest: { stories: ids.map((id) => ({ id, story: id })) },
  P: { config: {}, store: { root: join(tmpdir(), 'pxsig-no-such-store') } },
});
/** @param {ReturnType<typeof state>[]} list */
const srv = (list) =>
  /** @type {ServeContext} */ (
    /** @type {unknown} */ ({ states: new Map(list.map((S) => [S.name, S])) })
  );

test('several projects: a request names one, or an id one project owns; none is refused', () => {
  const s = srv([state('demo', ['a--one']), state('docs', ['b--one'])]);
  assert.equal(stateFor(s, { project: 'docs' }).name, 'docs');
  assert.equal(stateFor(s, { id: 'b--one' }).name, 'docs');
  assert.equal(stateFor(s, { story: 'a--one' }).name, 'demo');
  for (const q of [{}, undefined, { id: 'c--none' }])
    assert.throws(
      () => stateFor(s, q),
      (/** @type {Error & { status?: number }} */ e) =>
        e.status === 400 && e.message === 'name a project (projects: demo, docs)'
    );
  assert.throws(
    () => stateFor(s, { project: 'nope' }),
    (/** @type {Error & { status?: number }} */ e) => e.status === 404
  );
  // One project: it needs no name.
  assert.equal(stateFor(srv([state('demo', [])])).name, 'demo');
});

test("an id or story only a suite's manifest has names its project", (t) => {
  const root = mkdtempSync(join(tmpdir(), 'pxsig-suite-store-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(
    join(root, 'manifest.responsive.json'),
    JSON.stringify({ stories: [{ id: 'b--one@dark-390', story: 'b--wide', sig: 'b.psig' }] })
  );
  const docs = {
    ...state('docs', ['b--one']),
    P: {
      config: {},
      workspaceRoot: root,
      store: { root },
      manifestPath: (/** @type {string | null} */ s) => join(root, `manifest.${s}.json`),
    },
  };
  const s = srv([state('demo', ['a--one']), docs]);
  assert.equal(stateFor(s, { id: 'b--one@dark-390' }).name, 'docs');
  assert.equal(stateFor(s, { story: 'b--wide' }).name, 'docs');
});
