// `pxsig init` records the package's Storybook folders: `--storybook-static`, and `.storybook/` and
// `storybook-static/` when the folder has them. The written config opens as a valid project. No
// Storybook, no server: nothing here makes a request. The CLI runs piped, so as an agent: its
// plan, its answers and what it may not answer (the questions themselves: init-session.test.mjs).
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { userInfo } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { detectStorybook, initProject } from '../src/lib/setup.mjs';
import { openProject } from '../src/lib/workspace.mjs';
import { cli, env, tree } from './features-helpers.mjs';
import { testHome } from './fixture.mjs';

/** @param {string} dir */
const config = (dir) => JSON.parse(readFileSync(join(dir, 'pxsig.config.json'), 'utf8'));

test('detectStorybook: .storybook and storybook-static only when they are folders', () => {
  assert.deepEqual(detectStorybook(tree({})), { configDir: null, staticDir: null });
  const files = tree({ '.storybook': 'not a folder', 'storybook-static': '' });
  assert.deepEqual(detectStorybook(files), { configDir: null, staticDir: null });
  const both = tree({ '.storybook/main.ts': '', 'storybook-static/index.json': {} });
  assert.deepEqual(detectStorybook(both), {
    configDir: '.storybook',
    staticDir: 'storybook-static',
  });
});

test('initProject writes storybook.staticDir', () => {
  const dir = tree({});
  initProject({ dir, storybookStaticDir: 'sb-out' });
  assert.deepEqual(config(dir).storybook, { staticDir: 'sb-out' });
});

test('init --storybook-static writes storybook.staticDir, and the project resolves it', () => {
  const dir = tree({});
  const r = cli(['init', '--storybook-static', 'sb-out', '--json'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(config(dir).storybook, { staticDir: 'sb-out' });
  assert.deepEqual(JSON.parse(r.stdout).detected, { configDir: null, staticDir: null });
  const P = openProject({ cwd: dir, env });
  assert.equal(P.storybook.staticDir, join(dir, 'sb-out'));
  assert.equal(P.storybook.url, 'http://localhost:6006', 'the URL is still tried first');
});

test('init records .storybook/ and storybook-static/ it finds, and says so', () => {
  const dir = tree({ '.storybook/main.ts': '', 'storybook-static/index.json': {} });
  const r = cli(['init'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(config(dir).storybook, {
    configDir: '.storybook',
    staticDir: 'storybook-static',
  });
  assert.match(r.stdout, /found \.storybook\/: recorded as storybook\.configDir/);
  assert.match(r.stdout, /found storybook-static\/: recorded as storybook\.staticDir/);
  assert.match(r.stdout, /else the build in storybook-static/);
  const P = openProject({ cwd: dir, env });
  assert.equal(P.storybook.configDir, join(dir, '.storybook'));
});

test('init: a flag wins over what it finds; nothing found writes no storybook key', () => {
  const dir = tree({ '.storybook/main.ts': '', 'storybook-static/index.json': {} });
  const r = cli(
    ['init', '--storybook-config', 'config/sb', '--storybook-static', 'dist/sb', '--json'],
    dir
  );
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(config(dir).storybook, { configDir: 'config/sb', staticDir: 'dist/sb' });
  assert.deepEqual(JSON.parse(r.stdout).detected, { configDir: null, staticDir: null });
  const none = tree({});
  const plain = cli(['init'], none);
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(config(none).storybook, undefined);
  assert.doesNotMatch(plain.stdout, /found /);
  assert.match(plain.stdout, /Storybook must be running/);
});

test('init leaves an existing config alone, folders or not', () => {
  const dir = tree({ 'pxsig.config.json': { version: 1, srcRoot: 'src' } });
  mkdirSync(join(dir, '.storybook'));
  mkdirSync(join(dir, 'storybook-static'));
  writeFileSync(join(dir, 'storybook-static', 'index.json'), '{}');
  const r = cli(['init', '--json'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(config(dir), { version: 1, srcRoot: 'src' });
  assert.deepEqual(JSON.parse(r.stdout).detected, { configDir: null, staticDir: null });
});

test('init and a missing config name no absolute path: the folder by its name', () => {
  const dir = tree({});
  const forbidden = [dir, realpathSync(dir), testHome, userInfo().homedir];
  /** @param {string} text */
  const clean = (text) => {
    for (const p of forbidden.flatMap((x) => [x, JSON.stringify(x).slice(1, -1)]))
      assert.ok(!text.includes(p), `absolute path (${p}) in:\n${text}`);
  };
  const missing = cli(['doctor', '--plain'], dir);
  assert.equal(missing.status, 2, missing.stdout + missing.stderr);
  assert.match(missing.stderr, /in this folder or above it: run `pxsig init`/);
  clean(missing.stdout + missing.stderr);
  const plain = cli(['init', '--plain'], dir);
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stdout, new RegExp(`pxsig init — ${basename(dir)}`));
  assert.match(plain.stdout, /pxsig\.config\.json/);
  clean(plain.stdout + plain.stderr);
  const json = cli(['init', '--json'], tree({}));
  assert.deepEqual(JSON.parse(json.stdout).wrote, [
    'pxsig.config.json',
    '.pxsig/.gitignore',
    '.pxsig/.gitattributes',
  ]);
});

test('init --plan --json lists the questions and writes nothing', () => {
  const dir = tree({ 'src/a.css': '@media (min-width: 900px) { a { color: red } }' });
  const r = cli(['init', '--plan', '--json'], dir);
  assert.equal(r.status, 0, r.stderr);
  const { existing, questions } = JSON.parse(r.stdout);
  assert.equal(existing, false);
  /** @type {Record<string, { default: unknown, detected?: unknown, personOnly: boolean, personOnlyWhen?: string }>} */
  const by = Object.fromEntries(questions.map((/** @type {{ key: string }} */ q) => [q.key, q]));
  assert.equal(by.name.default, basename(dir));
  assert.deepEqual(by['capture.widths'].default, [390, 900, 1280]);
  assert.equal(by['approvals.byStory'].personOnly, true);
  assert.equal(by.a11y.personOnly, true, 'a11y is on: turning it off is a person’s');
  assert.match(String(by.a11y.personOnlyWhen), /turning it off/);
  assert.equal(by['perf.gate'], undefined, 'a setting the schema does not have yet is not asked');
  assert.deepEqual(readdirSync(dir).sort(), ['.git', 'src']);
});

test('an agent fills what the config lacks; a person-only answer is refused and named', () => {
  const dir = tree({});
  const r = cli(
    ['init', '--set', 'approvals.byStory=yes', '--set', 'capture.widths=390,1280', '--json'],
    dir
  );
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.refused, [
    {
      key: 'approvals.byStory',
      value: true,
      say: 'ask your user to run: pxsig init --set approvals.byStory=yes in a terminal',
    },
  ]);
  assert.equal(config(dir).approvals, undefined);
  assert.deepEqual(config(dir).capture, { widths: [1280, 390] });
  // a bad answer exits 2 and writes nothing
  const none = tree({});
  const bad = cli(['init', '--set', 'store.layout=flat'], none);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /store\.layout: must be one of package, colocated/);
  assert.deepEqual(readdirSync(none), ['.git']);
});

test('an existing config: the missing settings are listed, and written only with --write', () => {
  const dir = tree({ 'pxsig.config.json': { version: 1, srcRoot: 'src', label: 'Old' } });
  const args = ['init', '--set', 'label=New', '--answers', 'answers.json', '--json'];
  writeFileSync(join(dir, 'answers.json'), JSON.stringify({ 'store.layout': 'colocated' }));
  const r = cli(args, dir);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.changes, [{ op: 'set', key: 'store.layout', value: 'colocated' }]);
  assert.equal(out.written, false);
  assert.match(out.refused[0].say, /^the config already sets label: ask your user to run/);
  assert.deepEqual(config(dir), { version: 1, srcRoot: 'src', label: 'Old' });
  const w = cli([...args, '--write'], dir);
  assert.equal(w.status, 0, w.stderr);
  assert.equal(JSON.parse(w.stdout).written, true);
  assert.deepEqual(config(dir), {
    version: 1,
    srcRoot: 'src',
    label: 'Old',
    store: { layout: 'colocated' },
  });
  const plain = cli(['init', '--set', 'a11y=yes', '--plain'], dir);
  assert.match(plain.stdout, /Settings to add \(not written\)/);
  assert.match(plain.stdout, /pxsig init --set a11y=yes --write/);
});

test('nobody asked: the widths found are listed for a person, not written; --yes writes them', () => {
  const css = { 'src/a.css': '@media (min-width: 640px) { a { color: red } }' };
  const dir = tree(css);
  const r = cli(['init', '--json'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(config(dir), { version: 1, srcRoot: 'src' });
  const [u] = JSON.parse(r.stdout).undecided;
  assert.deepEqual([u.key, u.suggestion], ['capture.widths', [390, 640, 1280]]);
  const plain = cli(['init', '--write', '--plain'], dir);
  assert.deepEqual(config(dir), { version: 1, srcRoot: 'src' }, '--write adds no widths');
  assert.match(plain.stdout, /Widths not set: a person picks them/);
  assert.match(plain.stdout, /pxsig init --set capture\.widths=390,640,1280 --write/);
  const yes = tree(css);
  assert.equal(cli(['init', '--yes'], yes).status, 0);
  assert.deepEqual(config(yes).capture, { widths: [1280, 640, 390] });
});

/**
 * The init commands a run printed as next steps, each run as printed (in a fresh copy of the
 * package as that run left it), with the config each one leaves.
 * @param {{ stdout: string }} r a `--json` run
 * @param {() => string} copy the package as the run left it, anew; returns the folder to run in
 */
function runNext(r, copy) {
  /** @type {{ cmd: string }[]} */
  const next = JSON.parse(r.stdout).next;
  return next
    .map((n) => n.cmd)
    .filter((c) => c.split(' ')[1] === 'init')
    .map((cmd) => {
      const cwd = copy();
      const words = cmd.split(' ').slice(1);
      const ran = cli(words, cwd);
      assert.equal(ran.status, 0, `${cmd}: ${ran.stderr}`);
      return { cmd, config: existsSync(join(cwd, 'pxsig.config.json')) ? config(cwd) : null };
    });
}

test('every init command init prints as a next step does what it says, run as printed', () => {
  const css = { 'src/a.css': '@media (min-width: 640px) { a { color: red } }' };
  const widths = { widths: [1280, 640, 390] };
  // a new config, nobody asked: the widths are left to a person, and both commands set them
  const fresh = () => {
    const d = tree(css);
    cli(['init'], d);
    return d;
  };
  const r = cli(['init', '--json'], tree(css));
  const ran = runNext(r, fresh);
  assert.deepEqual(
    ran.map((x) => x.cmd),
    ['pxsig init --set capture.widths=390,640,1280 --write', 'pxsig init --yes --write']
  );
  for (const x of ran) assert.deepEqual(x.config.capture, widths, x.cmd);
  // an existing config with --yes: the proposal is written by the command printed for it
  const existing = () => tree({ ...css, 'pxsig.config.json': { version: 1, srcRoot: 'src' } });
  const yes = runNext(cli(['init', '--yes', '--json'], existing()), existing);
  assert.deepEqual(
    yes.map((x) => x.cmd),
    ['pxsig init --yes --write']
  );
  assert.deepEqual(yes[0].config.capture, widths);
  // command-line answers are given again; the folder is named relative to the current one
  const parent = () => {
    const p = tree({ 'ui/pxsig.config.json': { version: 1 } });
    return p;
  };
  /** @type {string} */
  let at = '';
  const set = runNext(cli(['init', 'ui', '--set', 'label=Shop', '--json'], parent()), () => {
    at = parent();
    return at;
  });
  assert.deepEqual(
    set.map((x) => x.cmd),
    ['pxsig init ui --set label=Shop --write']
  );
  assert.equal(config(join(at, 'ui')).label, 'Shop');
});
