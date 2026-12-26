// lib/manifest-read.mjs: a manifest whose entry has an id that is not one file name, or a sig
// outside the workspace, the store and srcRoot (as written, or through a symbolic link), is
// refused with the entry named, before a reader joins either into a path. Temp folders only; no
// Storybook, no engine.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, win32 } from 'node:path';
import { test } from 'node:test';
import { isFileNameId } from '../src/lib/entry-id.mjs';
import { checkManifest, entryPathProblem, readManifest } from '../src/lib/manifest-read.mjs';
import { findWorkspace, loadProject, SetupError, writeRunManifest } from '../src/lib/workspace.mjs';
import { undoEntries } from '../src/lib/approvals/undo.mjs';
import { firstBaseline, resolveContext, siblingEntries } from '../src/lib/integrity/context.mjs';
import { migrateLegacy } from '../src/lib/setup/migrate.mjs';
import { suiteManifestEntries } from '../src/lib/workspace/run-manifest.mjs';
import { buildData } from '../src/report.mjs';
import { projectSnapshot } from '../src/snapshot.mjs';
import { tempDir } from './fixture.mjs';

test('isFileNameId takes any one file name, an entry id or not, and nothing that leaves it', () => {
  for (const id of [
    'button--primary',
    'button--primary__Open Menu@dark',
    'a..b',
    '…',
    'a\u{1F600}',
  ])
    assert.equal(isFileNameId(id), true, id);
  for (const id of [
    '',
    '.',
    '..',
    '../x',
    'a/b',
    'a\\b',
    '/abs',
    'a\0b',
    'a\nb',
    'a\u0085b',
    'a\u009fb',
    'a\ud800b',
    'a\udc00',
    1,
    null,
  ])
    assert.equal(isFileNameId(id), false, String(id));
});

/** @param {import('node:test').TestContext} t */
const project = (t) => {
  const root = tempDir('manifest-read', t);
  mkdirSync(join(root, '.git'));
  writeFileSync(join(root, 'pxsig.workspace.json'), JSON.stringify({ projects: { ds: 'ds' } }));
  mkdirSync(join(root, 'ds'));
  writeFileSync(join(root, 'ds', 'pxsig.config.json'), JSON.stringify({ srcRoot: 'src' }));
  const ws = findWorkspace({ cwd: root, env: {} });
  return { root, P: loadProject(ws, ws.projects[0], { env: {} }) };
};

test('entryPathProblem names a bad id or sig and passes the baseline paths pxsig writes', (t) => {
  const { P } = project(t);
  const ok = (/** @type {string} */ id, /** @type {string} */ sig) =>
    assert.equal(entryPathProblem(P, { id, sig }), null, `${id} ${sig}`);
  ok('a--b', P.sigFor('a--b', 'ds/src/a/a.stories.tsx'));
  ok('a--b@dark', 'ds/src/a/__pxsig__/a--b@dark.psig');
  ok('a--b', 'ds/.pxsig/baselines/a/a--b.pxsig.json');
  ok('a--b', join(P.store.root, 'baselines', 'a', 'a--b.psig'));
  for (const [e, why] of /** @type {const} */ ([
    [{ id: '../../x', sig: 'ds/.pxsig/baselines/x.psig' }, /id that is not a single file name/],
    [{ id: 'a--b' }, /not a \.psig or \.pxsig\.json file/],
    [{ id: 'a--b', sig: 'ds/.pxsig/baselines/a--b.png' }, /not a \.psig/],
    [{ id: 'a--b', sig: '/etc/a--b.psig' }, /outside the workspace, the store and srcRoot/],
    [{ id: 'a--b', sig: '../../a--b.psig' }, /outside the workspace, the store and srcRoot/],
  ]))
    assert.match(String(entryPathProblem(P, e)), why, JSON.stringify(e));
});

test('checkManifest and readManifest refuse the whole manifest, naming the entry', (t) => {
  const { P } = project(t);
  const good = { id: 'a--b', sig: 'ds/.pxsig/baselines/a/a--b.psig' };
  const m = { stories: [good, { id: 'a--b/../../x', sig: good.sig }] };
  assert.throws(
    () => checkManifest(P, m, P.manifestPath()),
    (e) =>
      e instanceof SetupError &&
      /manifest\.json: entry "a--b\/\.\.\/\.\.\/x" has an id that is not a single file name/.test(
        e.message
      )
  );
  assert.equal(checkManifest(P, { stories: [good] }, P.manifestPath()).stories[0], good);
  assert.throws(
    () => checkManifest(P, { stories: [{ id: 'a\u009b2Jb', sig: good.sig }] }, P.manifestPath()),
    (e) =>
      e instanceof Error &&
      e.message.includes('entry "a\\u009b2Jb"') &&
      !e.message.includes('\u009b'),
    'a C1 control character is escaped in the message'
  );
  assert.throws(
    () => checkManifest(P, { stories: [{ id: 'a--b\ud800', sig: good.sig }] }, P.manifestPath()),
    (e) =>
      e instanceof SetupError &&
      e.message.includes(
        'entry "a--b\\ud800" has an id that is not valid Unicode (a lone surrogate)'
      ),
    'an id with a lone surrogate is refused, escaped in the message'
  );
  assert.equal(readManifest(P), null, 'no manifest: the fallback');
  mkdirSync(dirname(P.manifestPath()), { recursive: true });
  writeFileSync(P.manifestPath(), JSON.stringify(m));
  assert.throws(() => readManifest(P), SetupError);
});

test('the static report data and the run manifest refuse, and write nothing, for a manifest with a bad id', (t) => {
  const { root, P } = project(t);
  mkdirSync(P.store.root, { recursive: true });
  writeFileSync(
    P.manifestPath(),
    JSON.stringify({
      version: 2,
      stories: [{ id: '../../../escaped', sig: 'ds/.pxsig/baselines/a/a--b.psig' }],
    })
  );
  // The static report's data, read before it writes an image per entry (`writeStaticReport`).
  assert.throws(() => buildData(P), /entry "\.\.\/\.\.\/\.\.\/escaped"/);
  assert.throws(() => writeRunManifest(P), SetupError);
  assert.equal(existsSync(join(P.store.reports, '.run')), false, 'no run manifest');
  assert.deepEqual(
    readdirSync(root).filter((f) => f.startsWith('escaped')),
    [],
    'nothing beside the workspace'
  );
});

test("on Windows a sig on the store's own drive passes, and one elsewhere is refused", () => {
  const P = { workspaceRoot: 'C:\\ws', store: { root: 'D:\\store' }, srcRoot: 'C:\\ws\\src' };
  const io = { path: win32, real: (/** @type {string} */ p) => p };
  const why = (/** @type {string} */ sig) => entryPathProblem(P, { id: 'a--b', sig }, io);
  assert.equal(why('D:/store/baselines/a/a--b.psig'), null, 'store on another drive');
  assert.equal(why('ds/.pxsig/baselines/a/a--b.psig'), null);
  assert.equal(why('src\\a\\__pxsig__\\a--b.psig'), null);
  for (const sig of [
    'D:/other/a--b.psig',
    'E:/a--b.psig',
    '..\\..\\a--b.psig',
    '\\\\host\\s\\a--b.psig',
  ])
    assert.match(String(why(sig)), /outside the workspace, the store and srcRoot/, sig);
});

test(
  'a sig that a symbolic link leads out of the roots is refused',
  { skip: process.platform === 'win32' },
  (t) => {
    const { P } = project(t);
    const outside = tempDir('manifest-read-outside', t);
    writeFileSync(join(outside, 'a--b.psig'), '');
    const base = join(P.store.root, 'baselines');
    mkdirSync(base, { recursive: true });
    symlinkSync(outside, join(base, 'link'));
    symlinkSync(join(outside, 'a--b.psig'), join(base, 'file.psig'));
    symlinkSync(join(outside, 'gone.psig'), join(base, 'dangling.psig'));
    mkdirSync(join(base, 'real'));
    symlinkSync(join(base, 'real'), join(base, 'inner'));
    const why = (/** @type {string} */ sig) => entryPathProblem(P, { id: 'a--b', sig });
    for (const sig of ['link/a--b.psig', 'link/new/a--b.psig', 'file.psig', 'dangling.psig'])
      assert.match(String(why(join(base, sig))), /symbolic link leads outside/, sig);
    assert.equal(why(join(base, 'inner', 'a--b.psig')), null, 'a link that stays inside');
    assert.equal(why(join(base, 'new', 'a--b.psig')), null, 'a folder not made yet');
  }
);

test('suite manifests (as suites and as integrity siblings), undo, the snapshot and a legacy migration refuse a bad entry too', (t) => {
  const { root, P } = project(t);
  mkdirSync(P.store.root, { recursive: true });
  const good = { id: 'a--b', sig: 'ds/.pxsig/baselines/a/a--b.psig' };
  const bad = { id: '../../escaped', sig: good.sig };
  writeFileSync(P.manifestPath(), JSON.stringify({ version: 2, stories: [good] }));
  writeFileSync(P.manifestPath('wide'), JSON.stringify({ version: 2, stories: [bad] }));
  assert.throws(() => suiteManifestEntries(P), /manifest\.wide\.json: entry "\.\.\/\.\.\/escaped"/);
  // The integrity check reads suite manifests as siblings of the main one.
  assert.throws(() => siblingEntries(resolveContext(P)), /manifest\.wide\.json: entry/);
  // and asks git about the first baseline they name when the main one has none.
  assert.throws(
    () => firstBaseline(resolveContext(P), { stories: [] }),
    /manifest\.wide\.json: entry/
  );
  assert.throws(() => undoEntries(P, { stories: [good] }), SetupError);
  assert.throws(() => projectSnapshot(P), SetupError);
  // A pre-0.2 store: `js/pxsig.manifest.json`, its sig under the legacy folder.
  const from = join(root, 'legacy');
  mkdirSync(join(from, 'js'), { recursive: true });
  writeFileSync(
    join(from, 'js', 'pxsig.manifest.json'),
    JSON.stringify({
      stories: [
        { ...bad, sig: 'legacy/js/a.pxsig.json' },
        { id: 'a--b', sig: '/etc/x.pxsig.json' },
      ],
    })
  );
  const plan = migrateLegacy(P, { from, verify: false });
  assert.equal(plan.pack.length, 0);
  assert.equal(plan.problems.length, 2, plan.problems.join('\n'));
  assert.match(
    plan.problems[0],
    /entry "\.\.\/\.\.\/escaped" has an id that is not a single file name/
  );
  assert.match(plan.problems[1], /outside the workspace, the store and srcRoot/);
});
