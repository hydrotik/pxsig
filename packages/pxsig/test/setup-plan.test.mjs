// lib/init/setup-plan.mjs and the MCP's pxsig_setup_plan (tools/setup.mjs): init's plan as data,
// read-only, for a folder inside the one the server serves. In process: nothing starts a process
// (`pxsig init --plan --json` gives the same plan: init-storybook.test.mjs).
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { readSetup, setupPlan } from '../src/lib/init/setup-plan.mjs';
import { OUTSIDE, redact, setupPlanTool } from '../src/tools/setup.mjs';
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

test('pxsig_setup_plan: a package folder inside it, shown relative and quoted for a shell', () => {
  const root = tree({ 'packages/web/src/a.css': '', 'packages/my app/src/b.css': '' });
  const web = setupPlanTool({ dir: 'packages/web', root, home: '/nowhere/home' });
  assert.equal(web.dir, 'packages/web');
  assert.equal(byKey(web.questions).name.default, 'web');
  assert.equal(web.apply.command, 'pxsig init packages/web --set <key>=<value> --write');
  const spaced = setupPlanTool({ dir: 'packages/my app', root, home: '/nowhere/home' });
  assert.equal(spaced.apply.command, "pxsig init 'packages/my app' --set <key>=<value> --write");
});

test('pxsig_setup_plan refuses a folder outside the served one, a file, a missing folder and home', () => {
  const root = tree({ 'f.txt': 'x', 'home/me/.keep': '' });
  const home = join(root, 'home', 'me');
  const opts = { root, home };
  assert.throws(() => setupPlanTool({ ...opts, dir: '..' }), /inside the one the server serves/);
  assert.throws(() => setupPlanTool({ ...opts, dir: '/' }), /inside the one the server serves/);
  assert.throws(() => setupPlanTool({ ...opts, dir: 'f.txt' }), /no folder f\.txt/);
  assert.throws(() => setupPlanTool({ ...opts, dir: 'gone' }), /no folder gone/);
  assert.throws(() => setupPlanTool({ ...opts, dir: 'home/me' }), /home folder/);
  assert.throws(() => setupPlanTool({ ...opts, dir: 'home' }), /home folder or above/);
  assert.throws(() => setupPlanTool({ ...opts }), /home folder or above/, 'the root is above home');
});

test('the MCP tool: listed without `project`, read-only, person-only keys named; runs in PXSIG_WORKSPACE', async () => {
  const tool = tools.find((t) => t.name === 'pxsig_setup_plan');
  assert.ok(tool);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['dir']);
  assert.match(tool.description, /read-only/);
  assert.match(tool.description, /Writes nothing/);
  assert.match(tool.description, /pxsig init \[dir\] --set <key>=<value> --write/);
  assert.match(tool.description, /Person-only keys .* need a person/);
  const root = tree({});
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

test('pxsig_setup_plan: a symlink out of the served folder, or to home, is refused', () => {
  const outside = tree({ 'pxsig.config.json': { version: 1, name: 'secret-outside' } });
  const root = tree({ 'home/me/.keep': '' });
  const home = join(root, 'home', 'me');
  symlinkSync(outside, join(root, 'link'));
  symlinkSync(home, join(root, 'homelink'));
  const opts = { root, home, caseless: false };
  assert.throws(() => setupPlanTool({ ...opts, dir: 'link' }), /inside the one the server serves/);
  assert.throws(() => setupPlanTool({ ...opts, dir: 'homelink' }), /home folder/);
});

test(
  'pxsig_setup_plan: the home folder by another case, where the file system ignores case',
  {
    skip: process.platform !== 'darwin' && process.platform !== 'win32',
  },
  () => {
    const root = tree({ 'home/me/.keep': '' });
    const home = join(root, 'home', 'me');
    assert.throws(
      () => setupPlanTool({ root, home, dir: 'home/ME', caseless: true }),
      /home folder/
    );
    assert.throws(() => setupPlanTool({ root, home, dir: 'HOME', caseless: true }), /home folder/);
  }
);

test('pxsig_setup_plan: a refusal does not repeat the dir given', () => {
  const root = tree({});
  const abs = join(tree({}), 'elsewhere');
  assert.throws(
    () => setupPlanTool({ root, home: '/nowhere/home', dir: abs }),
    (/** @type {Error} */ e) => !e.message.includes(abs)
  );
});

test('pxsig_setup_plan: config paths that leave the served folder are redacted', () => {
  const root = tree({});
  mkdirSync(join(root, 'web', '.sb'), { recursive: true });
  const elsewhere = tree({});
  writeFileSync(
    join(root, 'web', 'pxsig.config.json'),
    JSON.stringify({
      version: 1,
      srcRoot: '../../../x',
      storybook: { configDir: elsewhere, staticDir: join(root, 'web', '.sb') },
    })
  );
  const out = setupPlanTool({ root, home: '/nowhere/home', dir: 'web' });
  const by = byKey(out.questions);
  assert.equal(by.srcRoot.default, OUTSIDE);
  assert.equal(by['storybook.configDir'].default, OUTSIDE);
  assert.equal(by['storybook.staticDir'].default, '.sb');
  const json = JSON.stringify(out);
  assert.ok(!json.includes(elsewhere) && !json.includes(root), 'no absolute path');
});

test('redact keeps URLs, $workspace/ paths and paths inside; a name starting with - is quoted as ./', () => {
  const at = { roots: ['/w'], dir: '/w/web' };
  assert.equal(redact('http://localhost:6006', at), 'http://localhost:6006');
  assert.equal(redact('$workspace/.storybook', at), '$workspace/.storybook');
  assert.equal(redact('$workspace/../x', at), OUTSIDE);
  assert.equal(redact('../shared', at), '../shared');
  assert.equal(redact('~/x', at), OUTSIDE);
  assert.deepEqual(redact({ a: ['/w/web/src', '/etc'] }, at), { a: ['src', OUTSIDE] });
  const root = tree({ '-x/.keep': '' });
  const out = setupPlanTool({ root, home: '/nowhere/home', dir: '-x' });
  assert.equal(out.apply.command, 'pxsig init ./-x --set <key>=<value> --write');
  assert.match(out.apply.rules, /^Run the command from the folder the server serves/);
});
