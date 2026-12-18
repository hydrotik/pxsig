// lib/init/setup-plan.mjs and the MCP's pxsig_setup_plan (tools/setup.mjs): init's plan as data,
// read-only, for a folder inside the one the server serves. In process: nothing starts a process
// (`pxsig init --plan --json` gives the same plan: init-storybook.test.mjs).
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { readSetup, setupPlan } from '../src/lib/init/setup-plan.mjs';
import { identity, OUTSIDE, redactPath, setupPlanTool } from '../src/tools/setup.mjs';
import { tools } from '../src/tools/index.mjs';
import { tree } from './features-helpers.mjs';

/** @param {ReturnType<typeof setupPlan>['questions']} questions */
const byKey = (questions) => Object.fromEntries(questions.map((q) => [q.key, q]));

test('readSetup: no config, a config, and one that does not parse as an object', () => {
  assert.deepEqual(readSetup(tree({})), { exists: false, config: {} });
  assert.deepEqual(readSetup(tree({ 'pxsig.config.json': { version: 1, name: 'web' } })), {
    exists: true,
    config: { version: 1, name: 'web' },
  });
  assert.deepEqual(readSetup(tree({ 'pxsig.config.json': '[1]' })), {
    exists: true,
    config: null,
  });
  assert.deepEqual(readSetup(tree({ 'pxsig.config.json': '{ nope' })), {
    exists: true,
    config: null,
  });
});

test('setupPlan: the questions with defaults and detected widths; the widths left to a person', () => {
  const dir = tree({ 'src/a.css': '@media (min-width: 900px) { a { color: red } }' });
  const p = setupPlan({ dir });
  assert.equal(p.existing, false);
  assert.deepEqual(p.undecided, ['capture.widths']);
  const by = byKey(p.questions);
  assert.deepEqual(by['capture.widths'].default, [390, 900, 1280]);
  assert.equal(by['approvals.byStory'].personOnly, true);
  assert.equal(by['perf.gate'], undefined, 'a setting the schema does not have yet is not asked');
  assert.deepEqual(readdirSync(dir).sort(), ['.git', 'src'], 'nothing written');
});

test('setupPlan on an existing config: the keys it sets are marked set', () => {
  const dir = tree({ 'pxsig.config.json': { version: 1, name: 'web', srcRoot: 'src' } });
  const p = setupPlan({ dir });
  assert.equal(p.existing, true);
  const by = byKey(p.questions);
  assert.equal(by.name.set, true);
  assert.equal(by.label.set, false);
});

test('pxsig_setup_plan: the plan for the served folder, with the command an agent answers with', () => {
  const root = tree({ 'src/a.css': '@media (min-width: 900px) { a { color: red } }' });
  const out = setupPlanTool({ root, home: '/nowhere/home' });
  const { dir, apply, ...plan } = out;
  assert.equal(dir, '.');
  assert.deepEqual(plan, setupPlan({ dir: root }));
  assert.equal(apply.command, 'pxsig init --set <key>=<value> --write');
  assert.match(apply.personOnly, /needs a person: ask your user to run `pxsig init --set/);
  assert.ok(!JSON.stringify(out).includes(root), 'no absolute path');
  assert.deepEqual(readdirSync(root).sort(), ['.git', 'src'], 'nothing written');
});

/**
 * A served folder whose workspace lists `projects` (name → folder), with `files` in it.
 * @param {Record<string, string>} projects
 * @param {Record<string, unknown>} [files]
 */
const workspace = (projects, files = {}) =>
  tree({ 'pxsig.workspace.json': { projects }, ...files });
const NO_HOME = '/nowhere/home';

test('pxsig_setup_plan: a project the workspace lists, by its folder or its name; quoted for a shell', () => {
  const root = workspace(
    { web: 'packages/web', spaced: 'packages/my app', dash: '-x' },
    { 'packages/web/src/a.css': '', 'packages/my app/src/b.css': '', '-x/.keep': '' }
  );
  const web = setupPlanTool({ dir: 'packages/web/', root, home: NO_HOME });
  assert.equal(web.dir, 'packages/web');
  assert.equal(byKey(web.questions).name.default, 'web');
  assert.equal(web.apply.command, 'pxsig init packages/web --set <key>=<value> --write');
  assert.equal(setupPlanTool({ dir: 'web', root, home: NO_HOME }).dir, 'packages/web', 'by name');
  const spaced = setupPlanTool({ dir: 'spaced', root, home: NO_HOME });
  assert.equal(spaced.apply.command, "pxsig init 'packages/my app' --set <key>=<value> --write");
  const dash = setupPlanTool({ dir: 'dash', root, home: NO_HOME });
  assert.equal(dash.apply.command, 'pxsig init ./-x --set <key>=<value> --write');
  assert.match(dash.apply.rules, /^Run the command from the folder the server serves/);
});

test('pxsig_setup_plan refuses a folder the workspace does not list, without repeating it', () => {
  const root = workspace(
    { web: 'web', gone: 'gone', up: '../up' },
    { 'web/.keep': '', 'f/.keep': '' }
  );
  const abs = join(tree({}), 'elsewhere');
  for (const dir of ['f', '..', '/', abs, 'up', '../up'])
    assert.throws(
      () => setupPlanTool({ root, home: NO_HOME, dir }),
      (/** @type {Error} */ e) =>
        e.message.endsWith('a project its workspace lists: ., web, gone') &&
        !e.message.includes(abs),
      dir
    );
  assert.throws(
    () => setupPlanTool({ root, home: NO_HOME, dir: 'gone' }),
    /^Error: no folder gone$/
  );
  assert.equal(
    setupPlanTool({ root: tree({}), home: NO_HOME }).dir,
    '.',
    'no workspace: the served folder'
  );
});

test('pxsig_setup_plan: a listed project that is a symlink out of the served folder is refused', () => {
  const outside = tree({ 'pxsig.config.json': { version: 1, name: 'secret-outside' } });
  const root = workspace({ link: 'link' });
  symlinkSync(outside, join(root, 'link'), 'junction');
  assert.throws(
    () => setupPlanTool({ root, home: NO_HOME, dir: 'link' }),
    /inside the one the server serves/
  );
});

test('pxsig_setup_plan: the home folder or one above it, by identity however it is spelt', () => {
  const root = workspace({ me: 'home/me', top: 'home' }, { 'home/me/.keep': '' });
  const real = join(root, 'home', 'me');
  // the home folder by another path (a symlink stands in for a firmlink or another case)
  const alias = join(tree({}), 'alias');
  symlinkSync(real, alias, 'junction');
  for (const home of [real, alias]) {
    assert.throws(() => setupPlanTool({ root, home, dir: 'me' }), /home folder or above/);
    assert.throws(() => setupPlanTool({ root, home, dir: 'top' }), /home folder or above/);
    assert.throws(() => setupPlanTool({ root, home }), /home folder or above/, 'the served folder');
  }
});

test('the MCP tool: listed without `project`, read-only, person-only keys named; runs in PXSIG_WORKSPACE', async () => {
  const tool = tools.find((t) => t.name === 'pxsig_setup_plan');
  assert.ok(tool);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['dir']);
  assert.match(tool.description, /read-only/);
  assert.match(tool.description, /Writes nothing/);
  assert.match(tool.description, /pxsig init \[dir\] --set <key>=<value> --write/);
  assert.match(tool.description, /Person-only keys .* need a person/);
  const root = workspace({ web: 'web' });
  mkdirSync(join(root, 'web'));
  writeFileSync(join(root, 'web', 'pxsig.config.json'), JSON.stringify({ version: 1 }));
  const before = process.env.PXSIG_WORKSPACE;
  process.env.PXSIG_WORKSPACE = root;
  try {
    const out = await tool.run({ dir: 'web' });
    assert.equal(out.dir, 'web');
    assert.equal(out.existing, true);
  } finally {
    if (before === undefined) delete process.env.PXSIG_WORKSPACE;
    else process.env.PXSIG_WORKSPACE = before;
  }
});

test('pxsig_setup_plan: folder settings that leave the served folder are redacted; other values are not', () => {
  const root = workspace({ web: 'web' }, { 'web/.sb/.keep': '' });
  const elsewhere = tree({});
  writeFileSync(
    join(root, 'web', 'pxsig.config.json'),
    JSON.stringify({
      version: 1,
      name: '/slashname',
      label: '~tilde label',
      srcRoot: '../../../x',
      storybook: { url: '/storybook/', configDir: elsewhere, staticDir: join(root, 'web', '.sb') },
    })
  );
  const out = setupPlanTool({ root, home: NO_HOME, dir: 'web' });
  const by = byKey(out.questions);
  assert.equal(by.srcRoot.default, OUTSIDE);
  assert.equal(by['storybook.configDir'].default, OUTSIDE);
  assert.equal(by['storybook.staticDir'].default, 'web/.sb');
  assert.equal(by.name.default, '/slashname');
  assert.equal(by.label.default, '~tilde label');
  assert.equal(by['storybook.url'].default, '/storybook/');
  const json = JSON.stringify(out);
  assert.ok(!json.includes(elsewhere) && !json.includes(root), 'no absolute path');
});

test('pxsig_setup_plan: under a symlinked served folder, an absolute value inside is shown from the served folder', () => {
  const realWs = workspace({ web: 'web' }, { 'web/src/.keep': '' });
  const root = join(tree({}), 'proj');
  symlinkSync(realWs, root, 'junction');
  writeFileSync(
    join(realWs, 'web', 'pxsig.config.json'),
    JSON.stringify({ version: 1, srcRoot: join(realpathSync(realWs), 'web', 'src') })
  );
  const out = setupPlanTool({ root, home: NO_HOME, dir: 'web' });
  assert.equal(byKey(out.questions).srcRoot.default, 'web/src', 'from the served folder');
});

test('redactPath: never the string as written; its path from the served folder, else outside', () => {
  const root = realpathSync(tree({ 'me/ws/web/src/.keep': '', 'me/ws/shared/.keep': '' }));
  const ws = join(root, 'me', 'ws');
  const at = { realRoot: ws, realDir: join(ws, 'web'), realWs: ws };
  assert.equal(redactPath('src', at), 'web/src');
  assert.equal(redactPath('../shared', at), 'shared');
  // climbs above the served folder (naming the folder above it) and back in: shown canonical
  assert.equal(redactPath('../../../me/ws/web/src', at), 'web/src');
  assert.equal(redactPath('src/../../../../me/ws/web/src', at), 'web/src');
  assert.equal(redactPath(join(ws, 'web', 'src'), at), 'web/src');
  assert.equal(redactPath('$workspace/.storybook', at), '.storybook');
  assert.equal(redactPath('$workspace/../x', at), OUTSIDE);
  assert.equal(redactPath('$HOME/x', at), OUTSIDE);
  assert.equal(redactPath('../../x', at), OUTSIDE);
  assert.equal(redactPath('~/x', at), OUTSIDE);
  assert.equal(redactPath('/etc', at), OUTSIDE);
  // Windows and UNC forms, on every system: outside the served folder, or not read here
  for (const v of [
    'C:\\Users\\me\\x',
    'C:/Users/me/x',
    '\\\\host\\share\\me',
    '//host/share/me',
    '/\\host\\share',
    '\\/host/share',
    '$workspace///host/share',
    '$workspace/C:/x',
    '..\\..\\me\\secret',
  ])
    assert.equal(redactPath(v, at), OUTSIDE, v);
  assert.equal(redactPath(null, at), null);
});

test('redactPath: the served folder spelt otherwise than its real path (a link; on Windows an 8.3 short name) is found by identity', () => {
  const real = realpathSync(tree({ 'ws/web/src/.keep': '', 'other/.keep': '' }));
  const spelt = join(tree({}), 'link');
  symlinkSync(join(real, 'ws'), spelt, 'junction');
  const at = { realRoot: spelt, realDir: join(spelt, 'web'), realWs: spelt };
  assert.equal(redactPath('src', at), 'web/src');
  assert.equal(redactPath(join(real, 'ws', 'web', 'src'), at), 'web/src');
  assert.equal(redactPath('.', at), 'web');
  assert.equal(redactPath('..', at), '.');
  assert.equal(redactPath('../../other', at), OUTSIDE);
  assert.equal(redactPath(join(real, 'other'), at), OUTSIDE);
});

test('identity: dev:ino; an ino of 0 is no identity, so it never matches (fail closed)', () => {
  assert.equal(identity({ dev: 5n, ino: 2n ** 63n }), `5:${2n ** 63n}`);
  assert.equal(identity({ dev: 5n, ino: 0n }), null);
  assert.equal(identity({ dev: 0n, ino: 0n }), null);
});

test('pxsig_setup_plan: serving a package of a monorepo, $workspace/ is read from the workspace root above it', () => {
  const outer = workspace({ inner: 'inner' }, { '.storybook/.keep': '', 'inner/src/.keep': '' });
  const root = join(outer, 'inner');
  writeFileSync(
    join(root, 'pxsig.config.json'),
    JSON.stringify({
      version: 1,
      srcRoot: '$workspace/inner/src',
      storybook: { configDir: '$workspace/.storybook' },
    })
  );
  const out = setupPlanTool({ root, home: NO_HOME });
  assert.equal(out.dir, '.');
  const by = byKey(out.questions);
  assert.equal(by.srcRoot.default, 'src', "the served folder's src");
  assert.equal(by['storybook.configDir'].default, OUTSIDE, "the workspace root's, above it");
});
