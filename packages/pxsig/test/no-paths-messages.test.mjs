/**
 * no-paths-messages.test.mjs — messages and log lines a person reads (and pastes into an issue)
 * carry no absolute path: doctor's machine rows and `--json` machine paths, the "no readable
 * manifest" error the server logs, the setup errors about a workspace or config file, and the
 * paths a person pastes or opens from the current folder (`dashboard build`'s serve line, the
 * static report's page, `--plain` image paths). An absolute path names the user.
 *
 *   node --test packages/pxsig/test/no-paths-messages.test.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { builtText } from '../src/dashboard.mjs';
import { forgetIgnored, notKept } from '../src/lib/decisions.mjs';
import { decisionProblems } from '../src/lib/integrity/problems.mjs';
import { acquireLock, describeLock, lockPath, readLock } from '../src/lib/lock.mjs';
import { herePath, machinePath } from '../src/lib/machine.mjs';
import { reconcile } from '../src/lib/integrity/reconcile.mjs';
import { ensureStorybook } from '../src/lib/static.mjs';
import { findWorkspace, loadProject, openProject, pickProject } from '../src/lib/workspace.mjs';
import { setupCommand } from '../src/setup.mjs';
import { readJsonFile } from '../src/lib/workspace/core.mjs';
import { fixture, hasRust, rustBin, tempDir, testEnv, testHome } from './fixture.mjs';
import { startServer } from './server-proc.mjs';
import { skipUnless } from './strict.mjs';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

/**
 * Fails when `text` names `dir` (as given or resolved), the temp folder or the home folder.
 * @param {string} text
 * @param {string} dir
 */
function noAbsolute(text, dir) {
  for (const p of [dir, realpathSync(dir), tmpdir(), realpathSync(tmpdir()), homedir()])
    assert.ok(!text.includes(p), `names an absolute path: ${text}`);
}

// POSIX paths (a made-up home folder): the spawned commands below cover each OS's own paths.
const posix = { skip: process.platform === 'win32' && 'POSIX paths' };

test(
  'machinePath: workspace-relative, else ~/…, else ../ from the workspace; never absolute',
  posix,
  () => {
    const mac = { platform: 'darwin', home: '/h/a' };
    const root = '/srv/repo';
    assert.equal(
      machinePath(`${root}/node_modules/.cache/pxsig`, { ...mac, root }),
      'node_modules/.cache/pxsig'
    );
    assert.equal(machinePath('/h/a/.config/pxsig', { ...mac, root }), '~/.config/pxsig');
    assert.equal(machinePath('/srv/other/.cache/pxsig', { ...mac, root }), '../other/.cache/pxsig');
    assert.equal(machinePath('/h/a/repo/x', { ...mac, root: '/h/a/repo' }), 'x');
  }
);

test(
  'herePath: ./ inside the current folder, ../ outside, ~/ when only that hides the home folder',
  posix,
  () => {
    const mac = { platform: 'darwin', home: '/h/a' };
    const cwd = '/h/a/repo';
    assert.equal(herePath('/h/a/repo/.pxsig/x.png', { ...mac, cwd }), './.pxsig/x.png');
    assert.equal(herePath('/h/a/repo', { ...mac, cwd }), '.');
    assert.equal(herePath('/h/a/site/index.html', { ...mac, cwd }), '../site/index.html');
    assert.equal(herePath('/srv/site', { ...mac, cwd }), '../../../srv/site');
    // From outside the home folder, a ../ path would spell it out.
    assert.equal(herePath('/h/a/site', { ...mac, cwd: '/srv/repo' }), '~/site');
    assert.equal(herePath('/opt/site', { ...mac, cwd: '/srv/repo' }), '../../opt/site');
  }
);

test('dashboard build prints a serve line that pastes from the current folder', () => {
  const cwd = tempDir('dash-build');
  const text = builtText(join(cwd, 'out dir'), false, cwd);
  assert.equal(text, "built ./out dir\nserve it: PXSIG_DASHBOARD_DIR='./out dir' pxsig serve");
  const away = builtText(join(dirname(cwd), 'elsewhere'), true, cwd);
  assert.match(away, /^built \.\.\/elsewhere\n/);
  for (const t of [text, away]) {
    noAbsolute(t, cwd);
    assert.doesNotMatch(t, /(^|[\s='])\//m, 'no path starts with /');
  }
});

test('doctor prints the approval guard folder without the workspace path', () => {
  const f = fixture({ withSigs: false });
  const cfg = tempDir('machine-home');
  const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'pxsig.mjs');
  const r = spawnSync(process.execPath, [cli, 'doctor', '--offline', '--plain'], {
    cwd: f.repo,
    encoding: 'utf8',
    env: {
      ...testEnv(testHome),
      PXSIG_WORKSPACE: '',
      PXSIG_NO_DELEGATE: '1',
      XDG_CONFIG_HOME: join(cfg, '.config'),
      LOCALAPPDATA: join(cfg, 'AppData', 'Local'),
      HOME: cfg,
      USERPROFILE: cfg,
    },
  });
  assert.match(r.stdout, /Approval guard files/, r.stdout + r.stderr);
  noAbsolute(r.stdout + r.stderr, f.repo);
});

test('"Reason not kept" and doctor\'s reports-not-ignored name the store, never an absolute path', () => {
  const f = fixture({ withSigs: false });
  spawnSync('git', ['init', '-q', f.repo]);
  const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'pxsig.mjs');
  const r = spawnSync(process.execPath, [cli, 'doctor', '--offline', '--json'], {
    cwd: f.repo,
    encoding: 'utf8',
    env: { ...testEnv(testHome), PXSIG_WORKSPACE: '', PXSIG_NO_DELEGATE: '1' },
  });
  const d = JSON.parse(r.stdout);
  const setup = /** @type {{ code: string, reason: string }[]} */ ((d.projects?.[0] ?? d).setup);
  const w = setup.find((x) => x.code === 'reports-not-ignored');
  assert.match(w?.reason ?? '', /^\.pxsig\/reports\/ is not git-ignored/, r.stdout + r.stderr);
  noAbsolute(String(w?.reason), f.repo);
  const P = openProject({ cwd: f.repo, env: { PXSIG_BIN: rustBin, PXSIG_WORKSPACE: '' } });
  const m = notKept(P);
  assert.equal(
    m,
    'Reason not kept: .pxsig/reports/ is not git-ignored. pxsig doctor shows the fix.'
  );
  noAbsolute(m, f.repo);
  // A rejection's note (the server's `notice`).
  const note = notKept(P, 'Note');
  assert.equal(
    note,
    'Note not kept: .pxsig/reports/ is not git-ignored. pxsig doctor shows the fix.'
  );
  noAbsolute(note, f.repo);
});

test('reconcile without a manifest names it relative to the workspace (the server logs it)', async () => {
  const root = tempDir('no-manifest');
  const ctx = /** @type {import('../src/lib/integrity/context.mjs').IntegrityContext} */ (
    /** @type {unknown} */ ({ repoRoot: root, manifestPath: join(root, '.pxsig', 'manifest.json') })
  );
  await assert.rejects(reconcile(ctx), (e) => {
    const err = /** @type {Error & { code?: string }} */ (e);
    assert.equal(err.message, 'no readable manifest at .pxsig/manifest.json');
    assert.equal(err.code, 'no-manifest');
    return true;
  });
});

test('setup errors about a workspace or config file name no absolute path', () => {
  const root = tempDir('setup-errors');
  mkdirSync(join(root, '.git'));
  const ws = join(root, 'pxsig.workspace.json');

  writeFileSync(ws, '{ "version": ');
  assert.throws(
    () => readJsonFile(ws),
    (e) => (noAbsolute(String(e), root), true)
  );
  assert.throws(
    () => readJsonFile(join(root, 'none.json')),
    (e) => (noAbsolute(String(e), root), true)
  );

  writeFileSync(ws, JSON.stringify({ version: 1, projects: [] }));
  assert.throws(
    () => findWorkspace({ cwd: root, env: {} }),
    (e) => (
      assert.match(/** @type {Error} */ (e).message, /^pxsig\.workspace\.json: "projects"/),
      true
    )
  );

  writeFileSync(ws, JSON.stringify({ version: 1, projects: { app: 'app' } }));
  const W = findWorkspace({ cwd: root, env: {} });
  assert.throws(
    () => loadProject(W, W.projects[0], { env: {} }),
    (e) => {
      assert.match(String(e), /no pxsig\.config\.json at app\/pxsig\.config\.json/);
      noAbsolute(String(e), root);
      return true;
    }
  );
});

test('a staticDir with no Storybook build is logged without its absolute path', async () => {
  const root = tempDir('static-dir');
  const dir = join(root, 'storybook-static');
  mkdirSync(dir);
  /** @type {string[]} */
  const logs = [];
  await ensureStorybook(
    { workspaceRoot: root, storybook: { url: 'http://127.0.0.1:1', staticDir: dir } },
    {
      log: (m) => logs.push(m),
      fetchImpl: () => Promise.reject(new Error('offline')),
    }
  );
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^storybook\.staticDir storybook-static holds no Storybook build/);
  noAbsolute(logs[0], root);
});

/**
 * Run the pxsig CLI in `cwd` with a home folder of its own.
 * @param {string[]} args
 * @param {string} cwd
 * @param {string} home
 * @param {Record<string, string>} [env]
 */
function pxsig(args, cwd, home, env = {}) {
  const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'pxsig.mjs');
  return spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...testEnv(testHome),
      PXSIG_WORKSPACE: '',
      PXSIG_NO_DELEGATE: '1',
      PXSIG_URL: 'http://127.0.0.1:1',
      XDG_CONFIG_HOME: join(home, '.config'),
      LOCALAPPDATA: join(home, 'AppData', 'Local'),
      HOME: home,
      USERPROFILE: home,
      ...env,
    },
  });
}

test('doctor --json gives its machine paths workspace- or home-relative', () => {
  const f = fixture({ withSigs: false });
  const home = tempDir('json-home');
  const r = pxsig(['doctor', '--offline', '--json'], f.repo, home);
  const { machine } = JSON.parse(r.stdout);
  noAbsolute(JSON.stringify(machine), f.repo);
  noAbsolute(r.stdout, f.repo);
  assert.match(machine.settings, /^~\/.*settings\.json$/);
  for (const p of [machine.settings, machine.tokens]) assert.ok(!isAbsolute(p), p);
});

test('entry --plain prints image paths that open from the current folder', () => {
  const f = fixture();
  const home = tempDir('plain-home');
  const sub = join(f.repo, 'src');
  for (const [cwd, head] of [
    [f.repo, './.pxsig/'],
    [sub, '../.pxsig/'],
  ]) {
    const r = pxsig(['entry', 'components-alpha--default', '--plain'], cwd, home);
    assert.equal(r.status, 0, r.stderr);
    noAbsolute(r.stdout, f.repo);
    const current = /- current: (\S+)/.exec(r.stdout)?.[1] ?? '';
    assert.ok(current.startsWith(head), r.stdout);
    assert.ok(existsSync(resolve(cwd, current)), current);
  }
});

test('report prints the page it wrote relative to the current folder', () => {
  const f = fixture({ withSigs: false });
  const home = tempDir('report-home');
  const dash = tempDir('report-dash');
  mkdirSync(join(dash, 'assets'));
  writeFileSync(join(dash, 'index.html'), '<!doctype html><title>pxsig</title>');
  const out = join(tempDir('report-out'), 'site');
  const r = pxsig(['report', '--out', out], f.repo, home, { PXSIG_DASHBOARD_DIR: dash });
  assert.equal(r.status, 0, r.stderr);
  noAbsolute(r.stdout, f.repo);
  const page = /\[report\] (\S.*?) · project/.exec(r.stdout)?.[1] ?? '';
  assert.match(page, /^\.\.\//);
  assert.ok(existsSync(resolve(f.repo, page)), page);
});

test('check names a missing engine binary from the current folder', () => {
  const f = fixture({ withSigs: false });
  const r = spawnSync(process.execPath, [join(src, 'check.mjs'), '--only', f.ids.ok], {
    cwd: f.repo,
    encoding: 'utf8',
    env: { ...f.env, PXSIG_BIN: join(f.repo, 'tools', 'pxsig'), PXSIG_WORKSPACE: '' },
  });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /the pxsig binary is missing \(\.\/tools\/pxsig\): /);
  noAbsolute(r.stderr, f.repo);
});

test(
  "the server's answer for a dashboard that is not built names it relative to the workspace",
  { skip: skipUnless(hasRust, 'Rust binary not built') },
  async () => {
    const f = fixture({ withSigs: false });
    const server = await startServer({
      cwd: f.repo,
      env: {
        ...f.env,
        PXSIG_BIN: rustBin,
        PXSIG_WORKSPACE: '',
        PXSIG_DASHBOARD_DIR: join(f.repo, 'no-dashboard'),
      },
    });
    try {
      const r = await fetch(`${server.url}/report/`);
      assert.equal(r.status, 404);
      // The server answers JSON (docs/server.md).
      const { error } = /** @type {{ error: string }} */ (await r.json());
      assert.equal(error, 'the dashboard is not built (no-dashboard)');
    } finally {
      await server.stop();
    }
  }
);

test('an unknown --project names the workspace file without its absolute path', () => {
  const f = fixture({ withSigs: false });
  const W = findWorkspace({ cwd: f.repo, env: {} });
  for (const cwd of [f.repo, tmpdir()])
    assert.throws(
      () => pickProject(W, { project: 'nope', cwd }),
      (e) => {
        assert.match(String(e), /no project "nope" in .+ \(projects: fixture\)/);
        noAbsolute(String(e), f.repo);
        return true;
      }
    );
});

test('setup --json gives the repository from the current folder, and its notes no path', async () => {
  const root = tempDir('setup-root');
  const r = await setupCommand({ root, flags: { assistant: 'vscode', print: true } });
  assert.ok(!isAbsolute(String(r.data.root)), String(r.data.root));
  noAbsolute(String(r.data.root), root);
  // The "pxsig is not installed" note (no node_modules here).
  const notes = r.blocks.map((b) => ('note' in b ? String(b.note) : '')).join('\n');
  assert.match(notes, /pxsig is not installed in .*node_modules: /);
  noAbsolute(notes, root);
});

test('projects names the workspace by its folder, in the heading and in --json', () => {
  const f = fixture({ withSigs: false });
  const home = tempDir('projects-home');
  const plain = pxsig(['projects', '--plain'], f.repo, home);
  assert.equal(plain.status, 0, plain.stderr);
  noAbsolute(plain.stdout, f.repo);
  const json = pxsig(['projects', '--json'], f.repo, home);
  assert.equal(JSON.parse(json.stdout).workspace, f.repo.split(/[\\/]/).at(-1));
  noAbsolute(json.stdout, f.repo);
});

test('projects --json names a project it cannot open without an absolute path', () => {
  const root = tempDir('projects-broken');
  mkdirSync(join(root, '.git'));
  mkdirSync(join(root, 'app'));
  writeFileSync(
    join(root, 'pxsig.workspace.json'),
    JSON.stringify({ version: 1, projects: { app: 'app' } })
  );
  const r = pxsig(['projects', '--json'], root, tempDir('projects-broken-home'));
  const p = JSON.parse(r.stdout);
  assert.match(String(p.projects[0].error), /pxsig\.config\.json/, r.stdout + r.stderr);
  noAbsolute(r.stdout, root);
});

test('a lock names its holder with no absolute path or host: manifest, check, the server, a lock from 0.7.7, a store outside', () => {
  const root = tempDir('lock-paths');
  const P = {
    workspaceRoot: root,
    store: { root: join(root, '.pxsig'), reports: join(root, '.pxsig', 'reports') },
  };
  /** @param {string} said */
  const noPath = (said) => {
    assert.ok(!said.includes(root), said);
    assert.ok(!said.includes(process.argv[1]), said);
    for (const w of said.split(/[\s`(),]+/)) assert.ok(!isAbsolute(w), `${w} in ${said}`);
  };
  // The holders the commands pass (cli/project.mjs, check/prepare.mjs, serve/projects.mjs).
  for (const [opts, named] of /** @type {const} */ ([
    [{ holder: 'manifest' }, '`pxsig manifest`'],
    [{ holder: 'check' }, '`pxsig check`'],
    [
      { holder: 'serve', command: 'pxsig serve', url: 'http://127.0.0.1:6070' },
      'the pxsig server at http://127.0.0.1:6070',
    ],
  ])) {
    const lock = acquireLock(P, opts);
    try {
      const held = /** @type {NonNullable<ReturnType<typeof readLock>>} */ (readLock(P));
      assert.ok(!isAbsolute(String(held.command).split(' ')[0]), String(held.command));
      const said = describeLock(P, held);
      assert.ok(said.startsWith(named), said);
      noPath(said);
    } finally {
      lock.release();
    }
  }
  // A lock 0.7.7 wrote holds the command line as run: named by its holder instead.
  mkdirSync(P.store.reports, { recursive: true });
  writeFileSync(
    lockPath(P),
    JSON.stringify({
      pid: process.pid,
      startedAt: new Date().toISOString(),
      host: 'elsewhere',
      holder: 'manifest',
      command: `${join(root, 'node_modules', 'pxsig', 'pxsig.mjs')} manifest`,
    })
  );
  const old = describeLock(
    P,
    /** @type {NonNullable<ReturnType<typeof readLock>>} */ (readLock(P))
  );
  assert.ok(old.startsWith('`pxsig manifest`'), old);
  noPath(old);
  // Another machine's lock (`host: 'elsewhere'` above) names no host.
  assert.match(old, / on another machine,/);
  assert.ok(!old.includes('elsewhere'), old);
  // Any other stored command: a Windows path, a UNC path, ~/, a number, a holder that is a path.
  /** @type {[unknown, unknown, string][]} */
  const odd = [
    ['C:\\Users\\alice\\pxsig\\pxsig.mjs manifest', 'manifest', '`pxsig manifest`'],
    ['\\\\host\\share\\pxsig.mjs check', 'check', '`pxsig check`'],
    ['pxsig ~/work/check', 'check', '`pxsig check`'],
    [42, 'migrate', '`pxsig migrate`'],
    // A home path, built here so the file holds none (scripts/check-clean.mjs).
    [null, ['', 'Users', 'alice', 'x'].join('/'), 'another pxsig process'],
  ];
  for (const [command, holder, named] of odd) {
    const said = describeLock(
      P,
      /** @type {any} */ ({ pid: 1, startedAt: 'then', holder, command })
    );
    assert.ok(said.startsWith(named), said);
    assert.ok(!/alice|share|~|[\\/]Users/.test(said), said);
  }
  // A store outside the workspace is named by its folder, never by a ../ path.
  const away = tempDir('lock-away');
  const Q = {
    workspaceRoot: root,
    store: { root: join(away, 'store'), reports: join(away, 'store', 'reports') },
  };
  const said = describeLock(Q, /** @type {any} */ ({ pid: 1, startedAt: 'then', holder: 'check' }));
  assert.ok(said.endsWith('holds the store store'), said);
  noPath(said);
  assert.ok(!said.includes('..'), said);
});

test('a store outside the workspace: "not kept" and reports-not-ignored name its folder, no ../', (t) => {
  const root = tempDir('ws-near');
  const away = tempDir('store-away');
  spawnSync('git', ['init', '-q', away]);
  const store = join(away, 'store');
  mkdirSync(join(store, 'reports'), { recursive: true });
  const P = /** @type {any} */ ({
    workspaceRoot: root,
    config: {},
    store: { root: store, reports: join(store, 'reports') },
  });
  forgetIgnored();
  t.after(forgetIgnored);
  /** @param {string} said */
  const noPath = (said) => {
    assert.ok(!said.includes('..'), said);
    assert.ok(!said.includes(away) && !said.includes(root), said);
  };
  const note = notKept(P, 'Note', { ignored: false, why: null });
  assert.equal(note, 'Note not kept: reports/ is not git-ignored. pxsig doctor shows the fix.');
  noPath(notKept(P, 'Reason', { ignored: false, why: 'git check-ignore exited 128' }));
  const problems = decisionProblems(
    /** @type {any} */ ({
      project: P,
      files: { approvals: join(store, 'approvals.ndjson'), a11y: join(store, 'a11y.json') },
    })
  );
  const r = problems.find((p) => p.code === 'reports-not-ignored');
  assert.ok(r, JSON.stringify(problems));
  assert.match(r.reason, /^store\/reports\/ is not git-ignored/);
  noPath(r.reason);
});
