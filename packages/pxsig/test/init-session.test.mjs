// lib/init/session.mjs and detect.mjs, and the config writes of initProject: how `pxsig init` asks
// a person, reads an agent's `--set`, leaves out settings the schema does not have yet, and builds
// or patches the config. The terminal is a list of typed lines; nothing starts a process.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { plan, resolveAnswers } from '../src/lib/init/questions.mjs';
import {
  askPerson,
  candidateLines,
  changeLines,
  isPerson,
  newConfig,
  promptOf,
  setPairs,
  unreadKeys,
} from '../src/lib/init/session.mjs';
import { detectSetup, storiesRoot } from '../src/lib/init/detect.mjs';
import { initProject } from '../src/lib/setup.mjs';
import { tree } from './features-helpers.mjs';
import { detected } from './init-questions-fixture.mjs';

const schema = createRequire(import.meta.url)('../schema/project.json');
const skip = unreadKeys(schema);

/**
 * A person who types `lines` in turn ('' is Enter); what was asked and said is kept.
 * @param {string[]} lines
 */
function terminal(lines) {
  /** @type {string[]} */
  const asked = [];
  /** @type {string[]} */
  const said = [];
  return {
    asked,
    said,
    /** @param {string} q */
    ask: async (q) => {
      asked.push(q);
      return lines.shift() ?? '';
    },
    /** @param {string} line */
    say: (line) => said.push(line),
  };
}

test('unreadKeys: the questions whose settings the schema does not have yet', () => {
  assert.deepEqual(skip, ['responsive.sweep.hints', 'perf.probe', 'perf.samples', 'perf.gate']);
  // a named suite's keys come through additionalProperties; a schema open to any key does not count
  const s = { properties: { suites: { additionalProperties: { properties: { modes: {} } } } } };
  assert.ok(!unreadKeys(s).includes('suites.responsive.modes'));
  assert.ok(unreadKeys({ additionalProperties: true }).includes('name'));
  assert.ok(!unreadKeys({}).includes('assistant'), 'an action is no setting');
});

test('a left-out key is not planned, and an answer to it is a SetupError', () => {
  const keys = plan({ dirName: 'web', skip }).questions.map((q) => q.key);
  for (const k of skip) assert.ok(!keys.includes(k), k);
  assert.throws(
    () => resolveAnswers({ dirName: 'web', skip, answers: { 'perf.samples': '2' } }),
    /perf\.samples: is not a setting this version of pxsig reads yet/
  );
});

test('askPerson: Enter on every question gives no answers, and the same config as --yes', async () => {
  const t = terminal([]);
  const input = { dirName: 'web', detected, skip };
  const answers = await askPerson({ input, ask: t.ask, say: t.say });
  assert.deepEqual(answers, {});
  assert.equal(t.asked[0], 'Project name [web]: ');
  assert.ok(t.asked.includes('Store layout (package, colocated) [package]: '));
  assert.ok(t.asked.includes('Breakpoint widths [390,640,1024,1280]: '));
  // the detected widths are said before their question, with where they were seen
  assert.deepEqual(t.said, [
    'Breakpoints found:',
    '  640px: @media ×3 in 2 files',
    '  768px: Storybook viewport Tablet',
    '  1024px: token lg in tokens/size.json',
  ]);
  assert.ok(!t.asked.some((q) => q.startsWith('Performance probe')), 'a left-out key is not asked');
});

test('askPerson: a typed answer is kept, a bad one said and asked again, later questions follow', async () => {
  // name, label, srcRoot, url, configDir, staticDir, then the layout (bad, then good); the widths
  // (bad, then good), then the order the new widths bring; Enter on the rest
  const t = terminal(['shop', '', '', '', '', '', 'nope', 'colocated']);
  const typed = t.ask;
  t.ask = async (q) => {
    if (q.startsWith('Breakpoint widths')) {
      t.asked.push(q);
      return t.asked.filter((x) => x === q).length === 1 ? '10' : '400,800';
    }
    if (q.startsWith('Widths in review')) {
      t.asked.push(q);
      return 'mobile';
    }
    return typed(q);
  };
  const input = { dirName: 'web', detected, skip };
  const answers = await askPerson({ input, ask: t.ask, say: t.say });
  assert.deepEqual(answers, {
    name: 'shop',
    'store.layout': 'colocated',
    'capture.widths': '400,800',
    'responsive.defaultWidth': 'mobile',
  });
  assert.ok(t.said.some((l) => /store\.layout: must be one of package, colocated/.test(l)));
  assert.ok(t.said.some((l) => /capture\.widths: each width must be a whole number/.test(l)));
  // the label's default follows the name typed before it
  assert.equal(t.asked[1], 'Title in the dashboard [shop]: ');
  const r = resolveAnswers({ ...input, answers });
  const c = newConfig(r.ops);
  assert.deepEqual(c.capture, { widths: [400, 800] });
  assert.deepEqual(c.responsive, { defaultWidth: 400 });
});

test('askPerson on an existing config asks only what it does not answer', async () => {
  const t = terminal([]);
  const config = { version: 1, name: 'web', srcRoot: 'src', a11y: false };
  const input = { config, dirName: 'web', detected: {}, skip };
  await askPerson({ input, onlyMissing: true, ask: t.ask, say: t.say });
  assert.ok(!t.asked.some((q) => /^(Project name|Stories folder|Accessibility checks)/.test(q)));
  assert.ok(t.asked.some((q) => q.startsWith('Title in the dashboard')));
  // answers given on the command line are not asked again
  const u = terminal([]);
  await askPerson({ input, answers: { label: 'Shop' }, ask: u.ask, say: u.say });
  assert.ok(!u.asked.some((q) => q.startsWith('Title in the dashboard')));
});

test('setPairs: every --set in order, the last per key; no = is an error', () => {
  assert.deepEqual(
    setPairs([
      'init',
      '--set',
      'a11y=no',
      '--json',
      '--set=capture.widths=390,768',
      '--set',
      'a11y=yes',
    ]),
    { a11y: 'yes', 'capture.widths': '390,768' }
  );
  assert.deepEqual(setPairs(['--set', 'label=a=b']), { label: 'a=b' });
  assert.throws(() => setPairs(['--set', 'a11y']), /--set takes key=value/);
  assert.throws(() => setPairs(['--set']), /--set takes key=value \(got nothing\)/);
});

test('promptOf, candidateLines and changeLines', () => {
  const q = plan({ dirName: 'web', skip }).questions.find((x) => x.key === 'storybook.configDir');
  assert.equal(
    promptOf(/** @type {NonNullable<typeof q>} */ (q)),
    'Storybook config folder [none]: '
  );
  assert.deepEqual(candidateLines([]), []);
  assert.deepEqual(
    candidateLines([{ width: 600, sources: [{ kind: 'container', count: 1, files: 1 }] }]),
    ['Breakpoints found:', '  600px: @container ×1 in 1 file']
  );
  assert.deepEqual(
    changeLines([
      { op: 'set', key: 'capture.widths', value: [390, 768] },
      { op: 'remove', key: 'defaultMode' },
    ]),
    ['capture.widths = 390,768', 'defaultMode: removed']
  );
});

test('newConfig: version, name, label and srcRoot first; srcRoot src unless answered', () => {
  const r = resolveAnswers({
    dirName: 'web',
    skip,
    answers: { 'store.layout': 'colocated', label: 'Shop', name: 'shop' },
  });
  const c = newConfig(r.ops);
  assert.deepEqual(Object.keys(c), ['version', 'name', 'label', 'srcRoot', 'store']);
  assert.equal(c.srcRoot, 'src');
  assert.equal(newConfig([{ op: 'set', key: 'srcRoot', value: 'lib' }]).srcRoot, 'lib');
});

test('storiesRoot: the common folder of the index import paths, inside the package', () => {
  /** @param {string[]} paths */
  const index = (paths) => ({
    entries: Object.fromEntries(paths.map((p, i) => [`s${i}`, { importPath: p }])),
  });
  assert.equal(storiesRoot(index(['./src/a/A.stories.tsx', './src/b/B.stories.tsx'])), 'src');
  assert.equal(storiesRoot(index(['./lib/ui/A.mdx', './lib/ui/x/B.stories.ts'])), 'lib/ui');
  assert.equal(storiesRoot(index(['./A.stories.tsx', './src/B.stories.tsx'])), null);
  assert.equal(storiesRoot(index(['../other/A.stories.tsx'])), null);
  assert.equal(storiesRoot(index([])), null);
  assert.equal(storiesRoot(null), null);
  assert.equal(storiesRoot({ entries: 'x' }), null);
});

test('detectSetup: the Storybook folders, the stories folder from the build, the widths', () => {
  const dir = tree({
    '.storybook/main.ts': '',
    'storybook-static/index.json': {
      v: 5,
      entries: { a: { importPath: './lib/A.stories.tsx' }, b: { importPath: './lib/x/B.mdx' } },
    },
    'lib/a.css': '@media (min-width: 768px) { a { color: red } }',
  });
  const d = detectSetup({ dir });
  assert.deepEqual(d.storybook, { configDir: '.storybook', staticDir: 'storybook-static' });
  assert.equal(d.srcRoot, 'lib');
  assert.deepEqual(d.widths?.suggestion, [390, 768, 1280]);
  // the config's own srcRoot is where widths are looked for
  assert.equal(detectSetup({ dir, config: { srcRoot: 'other' } }).widths, null);
  assert.deepEqual(detectSetup({ dir: tree({}) }), {
    srcRoot: null,
    storybook: { configDir: null, staticDir: null },
    modes: null,
    reactCompiler: null,
    widths: null,
  });
});

test('initProject: a whole new config, and a patch to an existing one', () => {
  const dir = tree({});
  initProject({ dir, config: { version: 1, srcRoot: 'lib', a11y: false } });
  const file = join(dir, 'pxsig.config.json');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), {
    version: 1,
    srcRoot: 'lib',
    a11y: false,
  });
  // a config that exists is not replaced by `config`
  initProject({ dir, config: { version: 1 } });
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).srcRoot, 'lib');
  const wrote = initProject({
    dir,
    patch: [
      { op: 'set', key: 'capture.widths', value: [390] },
      { op: 'remove', key: 'a11y' },
    ],
  });
  assert.ok(wrote.includes(file));
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), {
    version: 1,
    srcRoot: 'lib',
    capture: { widths: [390] },
  });
  writeFileSync(file, '[1]');
  assert.throws(
    () => initProject({ dir, patch: [{ op: 'set', key: 'a11y', value: true }] }),
    /does not parse as an object: nothing changed/
  );
  assert.equal(readFileSync(file, 'utf8'), '[1]');
});

test('undecided: Enter on the widths writes nothing, nor what follows; an answer still does', () => {
  const input = { dirName: 'web', detected, skip, undecided: ['capture.widths'] };
  const enter = resolveAnswers(input);
  assert.ok(!enter.ops.some((o) => o.key.startsWith('capture') || o.key.startsWith('responsive')));
  assert.deepEqual(resolveAnswers({ dirName: 'web', detected, skip }).config.capture, {
    widths: [1280, 1024, 640, 390],
  });
  const typed = resolveAnswers({ ...input, answers: { 'capture.widths': '390,800' } });
  assert.deepEqual(typed.config.capture, { widths: [800, 390] });
  // an agent on an existing config: still no widths from Enter
  const agent = resolveAnswers({ ...input, config: { version: 1 }, agent: true });
  assert.equal(agent.config.capture, undefined);
});

test('isPerson: a person at a terminal, never with --json', () => {
  assert.equal(isPerson({ human: true, format: 'pretty' }), true);
  assert.equal(isPerson({ human: true, format: 'json' }), false);
  assert.equal(isPerson({ human: false, format: 'plain' }), false);
});

test(
  'at a terminal, init --json --write keeps the agent rules: no existing or person-only key is written',
  { timeout: 20000 },
  async () => {
    const { initCommand } = await import('../src/cli/init.mjs');
    const { humanAtTerminal } = await import('../src/lib/term.mjs');
    const dir = tree({ 'pxsig.config.json': { version: 1, srcRoot: 'src', label: 'Old' } });
    const saved = { env: { ...process.env }, argv: process.argv, write: process.stdout.write };
    const tty = { in: process.stdin.isTTY, out: process.stdout.isTTY };
    const keep = new Set(['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP']);
    let out = '';
    try {
      // a simulated terminal with nothing saying CI or an assistant
      for (const k of Object.keys(process.env)) if (!keep.has(k)) delete process.env[k];
      process.stdin.isTTY = true;
      process.stdout.isTTY = true;
      assert.equal(humanAtTerminal(), true);
      const args = [
        'init',
        '--set',
        'label=New',
        '--set',
        'a11y=no',
        '--set',
        'store.layout=colocated',
      ];
      process.argv = [process.argv[0], 'cli.mjs', ...args, '--json', '--write'];
      process.stdout.write = (/** @type {string} */ s) => {
        out += s;
        return true;
      };
      await initCommand(
        /** @type {any} */ ({
          flags: { set: 'store.layout=colocated', json: true, write: true },
          format: 'json',
          rest: [dir],
          CMD: 'pxsig',
          here: join(import.meta.dirname, '..', 'src'),
          fail: (/** @type {string} */ m) => {
            throw new Error(m);
          },
        })
      );
    } finally {
      process.stdout.write = saved.write;
      process.argv = saved.argv;
      process.stdin.isTTY = tty.in;
      process.stdout.isTTY = tty.out;
      for (const k of Object.keys(process.env)) delete process.env[k];
      Object.assign(process.env, saved.env);
    }
    const r = JSON.parse(out);
    assert.deepEqual(
      r.refused.map((/** @type {{ key: string }} */ x) => x.key),
      ['label', 'a11y']
    );
    assert.equal(r.written, true);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'pxsig.config.json'), 'utf8')), {
      version: 1,
      srcRoot: 'src',
      label: 'Old',
      store: { layout: 'colocated' },
    });
  }
);
