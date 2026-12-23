/**
 * `pnpm ui:check` on a copy of the dashboard and docs/ui: it passes as committed, and fails when a
 * documented feature is removed, a contract component is added without its documentation, or a
 * design-system import appears outside src/ui/adapters/ or a relative import reaches into src/ui/.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { copyTree } from '../../../scripts/lib/copy-tree.mjs';

const dashboard = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const repo = path.resolve(dashboard, '..', '..');

/** A copy of the dashboard (no node_modules) and docs/ui, changed by `edit`, then checked. */
async function check(edit = () => {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'pxsig-ui-check-'));
  try {
    const d = path.join(root, 'packages', 'dashboard');
    copyTree(dashboard, d, {
      filter: (p) =>
        !p.includes(`${path.sep}node_modules`) && !p.includes(`${path.sep}test${path.sep}`),
    });
    copyTree(path.join(repo, 'docs', 'ui'), path.join(root, 'docs', 'ui'));
    const file = (rel) => path.join(d, rel);
    edit({
      read: (rel) => readFileSync(file(rel), 'utf8'),
      write: (rel, text) => writeFileSync(file(rel), text),
    });
    const { checkAll } = await import(
      `${pathToFileURL(path.join(d, 'ui-tools.mjs')).href}?${Math.random()}`
    );
    return await checkAll();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('the committed contract, docs and reference adapter agree', async () => {
  assert.deepEqual(await check(), []);
});

test('removing a documented feature fails', async () => {
  const problems = await check(({ read, write }) => {
    const f = read('src/ui/features/review.ts');
    const start = f.indexOf("  {\n    id: 'runs.history',");
    const end = f.indexOf("  {\n    id: 'diagnostics.research',");
    write('src/ui/features/review.ts', f.slice(0, start) + f.slice(end));
  });
  assert.ok(
    problems.includes('src/views/History.tsx belongs to no feature in src/ui/features.ts'),
    problems.join('\n')
  );
  assert.ok(problems.some((p) => /docs\/ui\/features\.md is out of date/.test(p)));
});

test('adding a contract component without its documentation fails', async () => {
  const problems = await check(({ read, write }) => {
    const c = read('src/ui/contract.ts');
    write(
      'src/ui/contract.ts',
      c.replace(
        "  Chart: { group: 'charts'",
        "  Tabs: { group: 'controls', required: false, role: 'tabs' },\n  Chart: { group: 'charts'"
      )
    );
  });
  for (const want of [
    /no section for Tabs/,
    /conformance\.json has no entry for Tabs/,
    /Tabs is in the contract but no feature/,
    /manifest\.json is out of date/,
  ])
    assert.ok(
      problems.some((p) => want.test(p)),
      `${want}\n${problems.join('\n')}`
    );
});

test('a design-system import outside the adapters fails, static or import()', async () => {
  const problems = await check(({ read, write }) =>
    write(
      'src/views/Help.tsx',
      [
        "import { Thing } from 'some-design-system';",
        read('src/views/Help.tsx'),
        "export const Lazy = React.lazy(() => import('lazy-design-system/button'));",
        "export type Props = import('typed-design-system').ButtonProps;",
      ].join('\n')
    )
  );
  for (const spec of ['some-design-system', 'lazy-design-system/button', 'typed-design-system'])
    assert.ok(
      problems.some((p) => p.startsWith(`src/views/Help.tsx: imports "${spec}"`)),
      problems.join('\n')
    );
});

test('a style of the reference adapter’s own over the design system fails', async () => {
  const problems = await check(({ write }) =>
    write(
      'src/ui/adapters/hydrotik/extra.css.ts',
      "import { globalStyle } from '@vanilla-extract/css';\nglobalStyle('[data-tone]', { color: 'red' });\n"
    )
  );
  assert.ok(
    problems.some((p) =>
      /reference adapter: packages\/dashboard\/src\/ui\/adapters\/hydrotik\/extra\.css\.ts: imports @vanilla-extract\/css/.test(
        p
      )
    ),
    problems.join('\n')
  );
});

test('a dashboard style on a design-system element fails unless listed', async () => {
  const problems = await check(({ read, write }) =>
    write(
      'src/styles/base.css.ts',
      `${read('src/styles/base.css.ts')}\nglobalStyle('[role="tab"]', { color: 'red' });\n`
    )
  );
  assert.ok(
    problems.some((p) =>
      p.startsWith('dashboard: styles/base.css.ts: globalStyle [role="tab"] reaches a role')
    ),
    problems.join('\n')
  );
});

test('outside src/ui/, a relative import into src/ui/ fails, except ../ui/tokens', async () => {
  const reaching = [
    ['src/views/Help.tsx', '../ui/adapters/hydrotik'],
    ['src/views/Help.tsx', '../ui/fallbacks'],
    ['src/parts/Schematic.tsx', '../ui/runtime'],
    ['src/App.tsx', './ui'],
    ['src/inspector/side/Side.tsx', '../../ui/contract'],
  ];
  const problems = await check(({ read, write }) => {
    for (const [file, spec] of reaching) write(file, `import { X } from '${spec}';\n${read(file)}`);
    // Allowed: the tokens by path, and any path inside src/ui/ itself.
    write(
      'src/views/Overview.tsx',
      `import { tokens } from '../ui/tokens';\n${read('src/views/Overview.tsx')}`
    );
    write(
      'src/ui/fallbacks.tsx',
      `import { X } from './runtime';\n${read('src/ui/fallbacks.tsx')}`
    );
  });
  for (const [file, spec] of reaching)
    assert.ok(
      problems.some((p) => p.startsWith(`${file}: imports "${spec}", inside src/ui/`)),
      `${file} -> ${spec}\n${problems.join('\n')}`
    );
  assert.equal(
    problems.filter((p) => /inside src\/ui\//.test(p)).length,
    reaching.length,
    problems.join('\n')
  );
});

test('a contract change without a version bump and a changes entry fails', async () => {
  const version = readFileSync(path.join(dashboard, 'src/ui/contract.ts'), 'utf8').match(
    /CONTRACT_VERSION = '([\d.]+)'/
  )[1];
  const [M, m] = version.split('.').map(Number);
  const next = `${M}.${m + 1}.0`;
  const esc = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const removed = await check(({ read, write }) =>
    write(
      'src/ui/contract.ts',
      read('src/ui/contract.ts').replace(
        "  Kbd: { group: 'controls', required: false, role: 'a keyboard key' },\n",
        ''
      )
    )
  );
  assert.ok(
    removed.some((p) =>
      new RegExp(
        `Kbd was removed.*CONTRACT_VERSION is still ${esc(version)}: bump it \\(major\\)`
      ).test(p)
    ),
    removed.join('\n')
  );
  const bumped = await check(({ read, write }) =>
    write(
      'src/ui/contract.ts',
      read('src/ui/contract.ts')
        .replace(`CONTRACT_VERSION = '${version}'`, `CONTRACT_VERSION = '${next}'`)
        .replace(
          "  /** A CSS size. Unset: the adapter's default. */\n  size?: string;",
          "  /** A CSS size. Unset: the adapter's default. */\n  size?: string;\n  spin?: boolean;"
        )
    )
  );
  assert.ok(
    bumped.some((p) => new RegExp(`no "## ${esc(next)}" section`).test(p)),
    bumped.join('\n')
  );
  assert.ok(
    bumped.some((p) =>
      new RegExp(`reference adapter: conformance\\.json says "contract": "${esc(version)}"`).test(p)
    ),
    bumped.join('\n')
  );
});

test('a contract component no feature renders passes only while NOT_YET_RENDERED names it', async () => {
  const features = 'src/ui/features/inspector.ts';
  const empty = 'export const NOT_YET_RENDERED = {};';
  const unrendered = await check(({ read, write }) =>
    write(features, read(features).replace(/,?\s*'TextField'/g, ''))
  );
  assert.ok(
    unrendered.includes(
      'TextField is in the contract but no feature in src/ui/features.ts renders it'
    ),
    unrendered.join('\n')
  );
  const named = await check(({ read, write }) => {
    write(features, read(features).replace(/,?\s*'TextField'/g, ''));
    write(
      'ui-tools.mjs',
      read('ui-tools.mjs').replace(empty, "export const NOT_YET_RENDERED = { TextField: 'x' };")
    );
  });
  assert.ok(!named.some((p) => p.includes('TextField')), named.join('\n'));
  const stale = await check(({ read, write }) =>
    write(
      'ui-tools.mjs',
      read('ui-tools.mjs').replace(
        empty,
        "export const NOT_YET_RENDERED = { TextField: 'x', Nope: 'x' };"
      )
    )
  );
  assert.ok(
    stale.includes('NOT_YET_RENDERED (ui-tools.mjs) names Nope, which is not in the contract'),
    stale.join('\n')
  );
  assert.ok(
    stale.includes(
      'TextField is rendered by a feature now: remove it from NOT_YET_RENDERED (ui-tools.mjs)'
    ),
    stale.join('\n')
  );
});
