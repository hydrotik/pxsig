import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appendBundled,
  bundledGraphPlugin,
  bundledPackages,
  dashboardPackages,
  GRAPH_FILE,
  graphPackages,
  licenseOf,
  packageOf,
  REF_PREFIX,
  resolvePackages,
} from './bundle-sbom.mjs';
import { buildRecord, format, gitState, graphList } from './build-record.mjs';

const script = fileURLToPath(new URL('./bundle-sbom.mjs', import.meta.url));
const store = '../../node_modules/.pnpm';

// A built dashboard whose bundle names packages the way an unminified Vite build does, and a
// node_modules tree (under `base/..`) holding some of their package.json files.
const BUNDLE = [
  `// ${store}/@scope+ui@1.9.0_@types+react@19.3.0_react@19.3.0/node_modules/@scope/ui/esm/Button.mjs`,
  `// ${store}/@scope+ui@1.9.0_@types+react@19.3.0_react@19.3.0/node_modules/@scope/ui/esm/Menu.mjs`,
  `// ${store}/charts@3.7.0_redux@5.0.1/node_modules/charts/es6/index.js`,
  `// ${store}/charts@3.7.0_redux@5.0.1/node_modules/redux/dist/redux.mjs`,
  `// ${store}/redux@5.0.1/node_modules/redux/dist/redux.mjs`,
  `// ${store}/immer@10.2.0/node_modules/immer/dist/immer.mjs`,
  `// ${store}/immer@11.1.4/node_modules/immer/dist/immer.mjs`,
  `// ../../node_modules/flat-pkg/index.js`,
  `// ../../src/app/App.tsx`,
  'var x = 1;',
].join('\n');

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'pxsig-bundle-sbom-'));
  const base = join(root, 'repo', 'packages', 'dashboard');
  const dash = join(root, 'dist', 'dashboard');
  mkdirSync(join(dash, 'assets'), { recursive: true });
  writeFileSync(join(dash, 'assets', 'app.js'), BUNDLE);
  writeFileSync(join(dash, 'index.html'), '<!doctype html>');
  /** @param {string} rel @param {object} pj */
  const pkg = (rel, pj) => {
    const dir = join(base, rel);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify(pj));
  };
  pkg(`${store}/@scope+ui@1.9.0_@types+react@19.3.0_react@19.3.0/node_modules/@scope/ui`, {
    license: 'MIT',
  });
  pkg(`${store}/charts@3.7.0_redux@5.0.1/node_modules/charts`, { license: 'MIT AND ISC' });
  pkg(`${store}/redux@5.0.1/node_modules/redux`, { licenses: [{ type: 'MIT' }] });
  pkg('../../node_modules/flat-pkg', { version: '2.0.0', license: 'ISC' });
  return { root, base, dash };
}

const SBOM = {
  bomFormat: 'CycloneDX',
  specVersion: '1.6',
  components: [
    { type: 'library', name: 'pxsig', 'bom-ref': 'i|pxsig@1.0.0', purl: 'pkg:npm/pxsig@1.0.0' },
  ],
  dependencies: [
    { ref: 'i', dependsOn: ['i|pxsig@1.0.0'] },
    { ref: 'i|pxsig@1.0.0', dependsOn: [] },
  ],
};

test('the packages come from the pnpm store paths, one per name and version, sorted', () => {
  const pkgs = bundledPackages(BUNDLE).map((p) => `${p.name}@${p.version ?? '?'}`);
  // charts' own link to redux is not an entry; the flat path has no version until resolved.
  assert.deepEqual(pkgs, [
    '@scope/ui@1.9.0',
    'charts@3.7.0',
    'flat-pkg@?',
    'immer@10.2.0',
    'immer@11.1.4',
    'redux@5.0.1',
  ]);
});

test('licences and flat versions are read from package.json; BUILD.json wins when present', () => {
  const { root, base, dash } = fixture();
  try {
    const got = () =>
      Object.fromEntries(
        dashboardPackages(dash, base).packages.map((p) => [`${p.name}@${p.version}`, p.license])
      );
    assert.deepEqual(got(), {
      '@scope/ui@1.9.0': 'MIT',
      'charts@3.7.0': 'MIT AND ISC',
      'flat-pkg@2.0.0': 'ISC',
      'immer@10.2.0': null,
      'immer@11.1.4': null,
      'redux@5.0.1': 'MIT',
    });
    writeFileSync(
      join(dash, 'BUILD.json'),
      JSON.stringify({ bundled: [{ name: 'immer', version: '11.1.4', license: 'MIT' }] })
    );
    assert.equal(got()['immer@11.1.4'], 'MIT');
    assert.equal(dashboardPackages(dash, base).file, 'dist/dashboard/assets/app.js');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('each package names the files it is in: module chunks and the classic script', () => {
  const { root, base, dash } = fixture();
  try {
    // The served build splits: immer@11 only in a chunk loaded on first use; the classic script
    // in classic/ holds everything.
    writeFileSync(join(dash, 'assets', 'app.js'), BUNDLE.replace(/.*immer@11.*\n/, ''));
    writeFileSync(
      join(dash, 'assets', 'Inspector.js'),
      `// ${store}/immer@11.1.4/node_modules/immer/dist/immer.mjs\n`
    );
    mkdirSync(join(dash, 'classic', 'assets'), { recursive: true });
    writeFileSync(join(dash, 'classic', 'assets', 'app.js'), BUNDLE);
    const { file, packages } = dashboardPackages(dash, base);
    const filesOf = (/** @type {string} */ k) =>
      packages.find((p) => `${p.name}@${p.version}` === k)?.files;
    assert.equal(file, 'dist/dashboard/assets/app.js');
    assert.deepEqual(filesOf('immer@11.1.4'), [
      'dist/dashboard/assets/Inspector.js',
      'dist/dashboard/classic/assets/app.js',
    ]);
    assert.deepEqual(filesOf('flat-pkg@2.0.0'), [
      'dist/dashboard/assets/app.js',
      'dist/dashboard/classic/assets/app.js',
    ]);
    const [c] = /** @type {any[]} */ (
      appendBundled(
        SBOM,
        packages.filter((p) => p.name === 'immer' && p.version === '11.1.4'),
        file
      ).components
    ).slice(1);
    assert.deepEqual(
      c.properties.filter((/** @type {{ name: string }} */ x) => x.name === 'pxsig:bundled-in'),
      [
        { name: 'pxsig:bundled-in', value: 'dist/dashboard/assets/Inspector.js' },
        { name: 'pxsig:bundled-in', value: 'dist/dashboard/classic/assets/app.js' },
      ]
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('licenseOf reads `license` and the old `licenses` list', () => {
  assert.equal(licenseOf({ license: 'MIT' }), 'MIT');
  assert.equal(licenseOf({ license: { type: 'ISC' } }), 'ISC');
  assert.equal(
    licenseOf({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] }),
    '(MIT OR Apache-2.0)'
  );
  assert.equal(licenseOf({}), null);
});

test('components are appended with purls, licences and a dependency of pxsig, once', () => {
  const pkgs = [
    { name: '@scope/ui', version: '1.9.0', path: 'x', license: 'MIT' },
    { name: 'charts', version: '3.7.0', path: 'y', license: '(MIT OR ISC)' },
    { name: 'odd', version: '1.0.0', path: 'z', license: 'SEE LICENSE IN LICENSE.md' },
  ];
  const once = appendBundled(SBOM, pkgs, 'dist/dashboard/assets/app.js');
  assert.deepEqual(appendBundled(once, pkgs, 'dist/dashboard/assets/app.js'), once);
  const [ui, charts, odd] = /** @type {any[]} */ (once.components).slice(1);
  assert.deepEqual(ui, {
    type: 'library',
    'bom-ref': `${REF_PREFIX}@scope/ui@1.9.0`,
    group: '@scope',
    name: 'ui',
    version: '1.9.0',
    licenses: [{ license: { id: 'MIT' } }],
    purl: 'pkg:npm/%40scope/ui@1.9.0',
    properties: [
      { name: 'cdx:npm:package:bundled', value: 'true' },
      { name: 'pxsig:bundled-in', value: 'dist/dashboard/assets/app.js' },
    ],
  });
  assert.deepEqual(charts.licenses, [{ expression: 'MIT OR ISC' }]);
  assert.deepEqual(odd.licenses, [{ license: { name: 'SEE LICENSE IN LICENSE.md' } }]);
  assert.deepEqual(once.dependencies?.[1].dependsOn, [
    `${REF_PREFIX}@scope/ui@1.9.0`,
    `${REF_PREFIX}charts@3.7.0`,
    `${REF_PREFIX}odd@1.0.0`,
  ]);
  assert.equal(once.dependencies?.length, 5);
});

test('the CLI rewrites the SBOM in place, deterministically, and checks its arguments', () => {
  const { root, base, dash } = fixture();
  try {
    const file = join(root, 'pxsig-npm.cdx.json');
    writeFileSync(file, JSON.stringify(SBOM));
    const run = () =>
      spawnSync(process.execPath, [script, '--dashboard', dash, '--sbom', file, '--base', base], {
        encoding: 'utf8',
      });
    assert.equal(run().status, 0);
    const first = readFileSync(file, 'utf8');
    assert.equal(run().stdout.trim().split(' ')[1], '6');
    assert.equal(readFileSync(file, 'utf8'), first);
    assert.equal(JSON.parse(first).components.length, 7);
    assert.equal(spawnSync(process.execPath, [script, '--dashboard', dash]).status, 2);
    assert.equal(
      spawnSync(process.execPath, [script, '--dashboard', dash, '--sbom', join(root, 'none')])
        .status,
      1
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('BUILD.json records the design-system commit, a dirty tree, the lock hashes and the bundle', () => {
  const { root, base, dash } = fixture();
  try {
    const ds = join(root, 'ds');
    mkdirSync(ds);
    writeFileSync(join(ds, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n');
    /** @param {string[]} a */
    const git = (...a) =>
      spawnSync(
        'git',
        [
          '-C',
          ds,
          '-c',
          'user.name=t',
          '-c',
          'user.email=t@example.invalid',
          '-c',
          'commit.gpgsign=false',
          ...a,
        ],
        {
          encoding: 'utf8',
        }
      );
    if (git('init', '-q').status !== 0) return; // no git here: nothing to check
    git('add', '.');
    git('commit', '-qm', 'one');
    const head = git('rev-parse', 'HEAD').stdout.trim();
    assert.deepEqual(gitState(ds), { commit: head, dirty: false });
    mkdirSync(join(ds, 'sub'));
    assert.equal(gitState(join(ds, 'sub')), null);
    writeFileSync(join(ds, 'pnpm-lock.yaml'), 'changed\n');
    const lock = join(root, 'pnpm-lock.yaml');
    writeFileSync(lock, 'x');
    const r = buildRecord({
      outDir: dash,
      adapter: 'plain',
      dsSource: ds,
      lockFile: lock,
      sourceDateEpoch: '1700000000',
      base,
    });
    assert.deepEqual(r.designSystem, {
      commit: head,
      dirty: true,
      lockSha256: createHash('sha256').update('changed\n').digest('hex'),
    });
    assert.equal(r.lockSha256, '2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881');
    assert.equal(r.builtAt, '2023-11-14T22:13:20.000Z');
    // The version pxsig serve compares a PXSIG_DASHBOARD_DIR build against (lib/dashboard-dir.mjs).
    assert.equal(
      r.pxsig,
      JSON.parse(readFileSync(new URL('../packages/pxsig/package.json', import.meta.url), 'utf8'))
        .version
    );
    assert.equal(r.bundled.length, 6);
    assert.equal(buildRecord({ outDir: dash, adapter: 'plain', base }).designSystem, null);
    // pxsig's own source: this checkout's commit by default; null outside one (a release).
    assert.ok(r.commit === null || /^[0-9a-f]{40}$/.test(r.commit), String(r.commit));
    assert.equal(typeof r.dirty, r.commit === null ? 'object' : 'boolean');
    const at = (/** @type {{ commit: string, dirty: boolean } | null} */ source) => {
      const { commit, dirty } = buildRecord({ outDir: dash, adapter: 'plain', base, source });
      return { commit, dirty };
    };
    assert.deepEqual(at({ commit: head, dirty: true }), { commit: head, dirty: true });
    assert.deepEqual(at(null), { commit: null, dirty: null });
    const text = format(r);
    assert.deepEqual(JSON.parse(text), r);
    assert.match(text, /\n {4}\{"name":"@scope\/ui","version":"1\.9\.0","license":"MIT"\},\n/);
    assert.ok(!text.includes(root) && !text.includes(dirname(root)), 'no paths');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

/**
 * A node_modules tree as a build resolves it: a pnpm store holding a package with a nested
 * package.json, a scoped package, one whose package.json names another package, a link to the
 * store from a flat node_modules, and a source file outside node_modules.
 */
function graphFixture() {
  const root = mkdtempSync(join(tmpdir(), 'pxsig-bundle-graph-'));
  /** @param {string} rel @param {string} text */
  const put = (rel, text) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  };
  const charts = 'node_modules/.pnpm/charts@3.7.0_redux@5.0.1/node_modules/charts';
  put(
    `${charts}/package.json`,
    JSON.stringify({ name: 'charts', version: '3.7.0', license: 'MIT' })
  );
  put(`${charts}/es6/package.json`, JSON.stringify({ type: 'module' }));
  put(`${charts}/es6/index.js`, '');
  const ui = 'node_modules/.pnpm/@scope+ui@1.9.0/node_modules/@scope/ui';
  put(
    `${ui}/package.json`,
    JSON.stringify({ name: '@scope/ui', version: '1.9.0', licenses: [{ type: 'ISC' }] })
  );
  put(`${ui}/esm/Button.mjs`, '');
  put('node_modules/odd/package.json', JSON.stringify({ name: 'other', version: '1.0.0' }));
  put('node_modules/odd/index.js', '');
  put('src/App.tsx', '');
  const fonts = 'node_modules/.pnpm/@fonts+inter@5.2.8/node_modules/@fonts/inter';
  put(
    `${fonts}/package.json`,
    JSON.stringify({ name: '@fonts/inter', version: '5.2.8', license: 'OFL-1.1' })
  );
  put(`${fonts}/index.css`, '');
  put(`${fonts}/files/inter-latin.woff2`, '');
  mkdirSync(join(root, 'app', 'node_modules'), { recursive: true });
  symlinkSync(join(root, charts), join(root, 'app', 'node_modules', 'charts'), 'junction');
  return {
    root,
    ids: {
      charts: join(root, charts, 'es6', 'index.js'),
      linked: join(root, 'app', 'node_modules', 'charts', 'es6', 'index.js'),
      ui: `${join(root, ui, 'esm', 'Button.mjs')}?inline`,
      odd: join(root, 'node_modules', 'odd', 'index.js'),
      own: join(root, 'src', 'App.tsx'),
      css: join(root, fonts, 'index.css'),
      // an asset's source as the bundle names it: relative to the build's root (app/)
      font: `../${fonts}/files/inter-latin.woff2`,
    },
  };
}

test('a module belongs to the package whose package.json names it, by its real path', () => {
  const { root, ids } = graphFixture();
  try {
    const charts = { name: 'charts', version: '3.7.0', license: 'MIT' };
    assert.deepEqual(packageOf(ids.charts), charts, 'the nested { "type": "module" } is skipped');
    assert.deepEqual(packageOf(ids.linked), charts, 'a link is followed to the store');
    assert.deepEqual(packageOf(ids.ui), { name: '@scope/ui', version: '1.9.0', license: 'ISC' });
    assert.equal(packageOf(ids.odd), null, 'a package.json that names another package');
    assert.equal(packageOf(ids.own), null, 'outside node_modules');
    assert.equal(packageOf('\0vite/preload-helper.js'), null, 'a virtual module');
    assert.equal(packageOf(join(root, 'node_modules', 'gone', 'x.js')), null, 'no such file');
    assert.deepEqual(
      graphPackages(
        [ids.charts, ids.linked, ids.ui, ids.odd, ids.own].map((id) => [id, 'assets/app.js'])
      ).map((p) => `${p.name}@${p.version}`),
      ['@scope/ui@1.9.0', 'charts@3.7.0']
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the build plugin lists the packages in the bundle with the files that hold them', () => {
  const { root, ids } = graphFixture();
  try {
    const file = join(root, 'out', GRAPH_FILE);
    const plugin = bundledGraphPlugin(file);
    plugin.configResolved({ root: join(root, 'app') });
    plugin.writeBundle(
      { dir: join(root, 'out', 'classic') },
      {
        'assets/app.js': {
          type: 'chunk',
          fileName: 'assets/app.js',
          modules: {
            [ids.charts]: { renderedLength: 10 },
            [ids.ui]: { renderedLength: 0 },
            [ids.own]: { renderedLength: 5 },
            // a stylesheet: its code is in the build's CSS file, not in the script
            [ids.css]: { renderedLength: 93 },
          },
        },
        'assets/inter-latin.woff2': {
          type: 'asset',
          fileName: 'assets/inter-latin.woff2',
          originalFileNames: [ids.font],
        },
        'assets/style.css': {
          type: 'asset',
          fileName: 'assets/style.css',
          originalFileNames: ['style.css'],
        },
      }
    );
    assert.deepEqual(graphList(join(root, 'out')), [
      {
        name: '@fonts/inter',
        version: '5.2.8',
        license: 'OFL-1.1',
        files: ['classic/assets/inter-latin.woff2', 'classic/assets/style.css'],
      },
      { name: 'charts', version: '3.7.0', license: 'MIT', files: ['classic/assets/app.js'] },
    ]);
    assert.equal(graphList(root), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a path with no version takes it from BUILD.json when one entry has that name', () => {
  const flat = [{ name: 'immer', version: null, path: 'node_modules/immer' }];
  /** @param {{ name: string, version: string, license: string }[]} known */
  const one = (known) => resolvePackages(flat, '/nowhere', known)[0];
  assert.deepEqual(one([{ name: 'immer', version: '11.1.4', license: 'MIT' }]), {
    ...flat[0],
    version: '11.1.4',
    license: 'MIT',
  });
  const two = [
    { name: 'immer', version: '10.2.0', license: 'MIT' },
    { name: 'immer', version: '11.1.4', license: 'MIT' },
  ];
  assert.equal(one(two).version, null, 'two versions, nothing on disk: no version');
  const { root, dash } = fixture();
  try {
    // A flat path for immer and BUILD.json's two versions: both are listed, the path's files theirs.
    writeFileSync(join(dash, 'assets', 'app.js'), '// node_modules/immer/dist/immer.mjs\n');
    writeFileSync(
      join(dash, 'BUILD.json'),
      JSON.stringify({
        bundled: [
          ...two,
          {
            name: 'fonts',
            version: '5.2.8',
            license: 'OFL-1.1',
            files: ['classic/assets/style.css'],
          },
        ],
      })
    );
    assert.deepEqual(
      dashboardPackages(dash, join(root, 'none')).packages.map((p) => [
        `${p.name}@${p.version}`,
        p.license,
        p.files,
      ]),
      [
        // the module graph's files, from BUILD.json
        ['fonts@5.2.8', 'OFL-1.1', ['dist/dashboard/classic/assets/style.css']],
        ['immer@10.2.0', 'MIT', ['dist/dashboard/assets/app.js']],
        ['immer@11.1.4', 'MIT', ['dist/dashboard/assets/app.js']],
      ]
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("BUILD.json takes the module graph's list over the module paths", () => {
  const { root, base, dash } = fixture();
  try {
    const graph = [
      { name: 'charts', version: '3.7.0', license: 'MIT', files: ['classic/assets/app.js'] },
    ];
    assert.deepEqual(buildRecord({ outDir: dash, adapter: 'plain', base, graph }).bundled, graph);
    writeFileSync(join(dash, GRAPH_FILE), JSON.stringify(graph));
    assert.deepEqual(buildRecord({ outDir: dash, adapter: 'plain', base }).bundled, graph);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
