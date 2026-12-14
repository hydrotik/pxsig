// changelog.mjs: what a fragment may hold, how a release merges them, and the CHANGELOG.md guard.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  HEADINGS,
  directEdit,
  merge,
  changedSince,
  missingFragment,
  nothingToDo,
  parseFragment,
  previousVersion,
  readFragments,
  release,
  splitChangelog,
  upgrading,
} from './changelog.mjs';
import { relink } from './lib/md-relink.mjs';

test('a fragment is one or more known sections, each a list', () => {
  const { sections, problems } = parseFragment(
    '### Fixed\n\n- **One.** Text\n  that wraps.\n\n### Added\n\n- Two.\n'
  );
  assert.deepEqual(problems, []);
  assert.equal(sections.get('Fixed'), '- **One.** Text\n  that wraps.');
  assert.equal(sections.get('Added'), '- Two.');
});

test('a malformed fragment names each problem', () => {
  /** @param {string} t */
  const p = (t) => parseFragment(t, 'f.md').problems.join('\n');
  assert.match(p('### Improvements\n\n- x\n'), /unknown heading "Improvements"/);
  assert.match(p('- x\n'), /text before the first/);
  assert.match(p('## Unreleased\n### Fixed\n- x\n'), /only "### <Heading>" sections/);
  assert.match(p('### Fixed\n\n'), /"Fixed" has no entries/);
  assert.match(p('### Fixed\n\nprose, not a list\n'), /must be a list/);
  assert.match(p('### Fixed\n- a\n### Fixed\n- b\n'), /appears twice/);
  assert.match(p(''), /empty/);
});

test('a breaking or behaviour change says what a consumer does: a "To update:" line', () => {
  /** @param {string} t */
  const p = (t) => parseFragment(t, 'f.md').problems;
  assert.match(
    p('### Breaking changes\n\n- **Gone.** The flag is removed.\n').join('\n'),
    /"Breaking changes": "Gone" has no "To update:" line/
  );
  assert.match(
    p('### Behaviour changes\n\n- **A.** x\n  To update: y.\n- **B.** z\n').join('\n'),
    /"B" has no "To update:"/,
    'each entry, not the section'
  );
  assert.deepEqual(p('### Behaviour changes\n\n- **A.** x\n  To update: nothing to do.\n'), []);
  assert.deepEqual(p('### Breaking changes\n\n- **A.** x\n  - To update: pass `--y`.\n'), []);
  assert.deepEqual(p('### Fixed\n\n- **A.** no line needed here.\n'), []);
});

test('a release opens with "Upgrading from <previous>", the to-dos first', () => {
  const f = parseFragment(
    '### Breaking changes\n\n- **Flag gone.** Text\n  that wraps.\n  To update: pass\n  `--y` instead.\n\n### Behaviour changes\n\n- **Quieter.** x\n  To update: nothing to do.\n'
  ).sections;
  assert.equal(
    upgrading([f], '0.3.2'),
    '### Upgrading from 0.3.2\n\n- **Flag gone.** Pass `--y` instead.\n- **Nothing to do:** Quieter.\n'
  );
  assert.equal(upgrading([new Map([['Fixed', '- x']])], '0.3.2'), '', 'none without such changes');
  assert.equal(previousVersion('## 0.3.2 - 2026-10-24\n\n## 0.3.1 - x\n'), '0.3.2');
  const out = release(CHANGELOG, [{ sections: f }], '0.4.0', '2026-11-01');
  assert.match(out, /## 0\.4\.0 - 2026-11-01\n\n### Upgrading from 0\.3\.2\n\n- \*\*Flag gone/);
  assert.ok(out.indexOf('### Upgrading') < out.indexOf('### Breaking changes'));
});

test('"Nothing to do" lists only a line that asks no one to act', () => {
  for (const what of [
    'nothing to do.',
    'nothing to do',
    'nothing to do: an old record is read as before.',
    "nothing to do; a log that reads the check's stderr sees the new step lines.",
  ])
    assert.ok(nothingToDo(what), what);
  for (const what of [
    // Who has nothing to do is named: the rest says what the others do (0.7.8's shape).
    'nothing to do in the dashboard. A script that approved a passing entry runs `pxsig check --update` for it instead.',
    'nothing to do for the dashboard: it sends a rule id or no rule; a script leaves `rule` out to take every rule off.',
    'nothing to do for the Storybook addon: it reads only those routes; a Storybook page that read other routes reads them from the dashboard instead.',
    'nothing to do with the addon of the same release. A client of `/__pxsig/status` now sees `new`.',
    // A clause after ";" names the case in which someone acts.
    'nothing to do; with Storybook down, re-check the entry once it is up.',
    'nothing to do; to clear a decision with a check, run one with axe.',
    'nothing to do; if a script reads the count, add `new`.',
    'nothing to doubt: pass `--y`.',
    'pass `--y` instead.',
  ])
    assert.ok(!nothingToDo(what), what);
  const f = parseFragment(
    '### Behaviour changes\n\n- **Scoped.** x\n  To update: nothing to do for the dashboard: it sends none; a script\n  sends one of the three.\n- **Quiet.** x\n  To update: nothing to do: the text only.\n'
  ).sections;
  assert.equal(
    upgrading([f], '0.7.7'),
    '### Upgrading from 0.7.7\n\n- **Scoped.** Nothing to do for the dashboard: it sends none; a script sends one of the three.\n- **Nothing to do:** Quiet.\n'
  );
});

const CHANGELOG =
  '# Changelog\n\nIntro.\n\n## Unreleased\n\n### Security\n\n- Old guard.\n\n## 0.3.2 - 2026-10-24\n\nSummary.\n\n### Added\n\n- Earlier.\n';

test('Unreleased is found between its heading and the next version', () => {
  const { head, unreleased, tail } = splitChangelog(CHANGELOG);
  assert.ok(head.endsWith('## Unreleased\n'));
  assert.equal(unreleased.sections.get('Security'), '- Old guard.');
  assert.ok(tail.startsWith('## 0.3.2'));
});

test('a release merges Unreleased first, then fragments, in heading order', () => {
  const a = parseFragment('### Security\n\n- From a.\n').sections;
  const b = parseFragment('### Behaviour changes\n\n- From b.\n\n### Fixed\n\n- Fix b.\n').sections;
  const out = release(CHANGELOG, [{ sections: a }, { sections: b }], '0.4.0', '2026-11-01');
  const order = [
    '## Unreleased',
    '## 0.4.0 - 2026-11-01',
    '### Behaviour changes',
    '- From b.',
    '### Fixed',
    '### Security',
    '- Old guard.',
    '- From a.',
    '## 0.3.2',
  ];
  let at = -1;
  for (const s of order) {
    const i = out.indexOf(s, at + 1);
    assert.ok(i > at, `"${s}" in order`);
    at = i;
  }
  assert.match(out, /## Unreleased\n\n## 0\.4\.0/, 'Unreleased is left empty');
  assert.throws(
    () => release('# C\n\n## Unreleased\n\n## 0.1.0 - x\n', [], '0.2.0', 'd'),
    /nothing to release/
  );
});

test('merge keeps HEADINGS order and skips empty headings', () => {
  const m = merge([new Map([['Fixed', '- f']]), new Map([['Added', '- a']])]);
  assert.equal(m, '### Added\n\n- a\n\n### Fixed\n\n- f\n');
  assert.deepEqual(HEADINGS.slice(0, 2), ['Breaking changes', 'Behaviour changes']);
});

test('only a release/ branch may edit CHANGELOG.md', () => {
  assert.equal(directEdit(['changelog.d/x.md'], 'feat/x'), null);
  assert.equal(directEdit(['CHANGELOG.md'], 'release/0.4.0'), null);
  // A string here (assert.match fails the test on null).
  assert.match(
    /** @type {string} */ (directEdit(['CHANGELOG.md', 'a.mjs'], 'feat/x')),
    /add a fragment in changelog\.d\//
  );
});

test('a branch that changes shipped code adds a fragment, or says "Changelog: none"', () => {
  const code = ['packages/pxsig/src/cli.mjs', 'docs/cli.md'];
  // A string here (assert.match fails the test on null).
  assert.match(
    /** @type {string} */ (missingFragment(code, [], ['fix(cli): x\n\nWhy.\n'], 'fix/x')),
    /packages\/pxsig\/src\/cli\.mjs\) with no fragment in changelog\.d\//
  );
  for (const f of [
    'crates/pxsig-core/src/compare.rs',
    'packages/storybook-addon/manager.mjs',
    'packages/dashboard/src/App.tsx',
  ])
    assert.ok(missingFragment([f], [], [], 'feat/x'), f);
  assert.equal(missingFragment(code, ['changelog.d/cli-fix.md'], [], 'fix/x'), null);
  assert.ok(
    missingFragment(code, ['changelog.d/README.md'], [], 'fix/x'),
    'README is not a fragment'
  );
  assert.equal(missingFragment(code, [], ['refactor: y\n\nChangelog: none\n'], 'fix/x'), null);
  assert.ok(missingFragment(code, [], ['refactor: y\n\nChangelog: none, really\n'], 'fix/x'));
  assert.equal(missingFragment(code, [], [], 'release/0.6.0'), null);
  // Not shipped code: tests, scripts, docs, the addon's tests and config.
  assert.equal(
    missingFragment(
      [
        'packages/pxsig/test/a.test.mjs',
        'scripts/x.mjs',
        'docs/a.md',
        'packages/storybook-addon/test/a.test.mjs',
        'crates/pxsig-cli/Cargo.toml',
      ],
      [],
      [],
      'chore/x'
    ),
    null
  );
});

test('changedSince finds a fragment a branch adds, against its base (the git call itself)', () => {
  // A throwaway repository: `git init` installs no hooks.
  const dir = mkdtempSync(join(tmpdir(), 'changelog-since-'));
  try {
    /** @param {string[]} a */
    const git = (...a) =>
      execFileSync('git', a, {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: 't',
          GIT_AUTHOR_EMAIL: 't@t',
          GIT_COMMITTER_NAME: 't',
          GIT_COMMITTER_EMAIL: 't@t',
        },
      }).trim();
    git('init', '-q', '-b', 'main');
    git('config', 'commit.gpgsign', 'false');
    mkdirSync(join(dir, 'changelog.d'));
    writeFileSync(join(dir, 'changelog.d', 'README.md'), 'readme\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'base');
    const base = git('rev-parse', 'HEAD');
    mkdirSync(join(dir, 'crates', 'x', 'src'), { recursive: true });
    writeFileSync(join(dir, 'crates', 'x', 'src', 'io.rs'), 'fn main() {}\n');
    writeFileSync(join(dir, 'changelog.d', 'png.md'), '### Changed\n\n- x\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'change');
    assert.deepEqual(changedSince(base, {}, dir).sort(), [
      'changelog.d/png.md',
      'crates/x/src/io.rs',
    ]);
    assert.deepEqual(changedSince(base, { filter: 'AM', paths: ['changelog.d'] }, dir), [
      'changelog.d/png.md',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('relink: relative targets rewritten for the new folder; URLs, anchors and root paths kept', () => {
  const to = { from: 'changelog.d', to: '' };
  assert.equal(
    relink('See [drift](../docs/integrity.md#drift) and ![x](img/a.png "t").', to),
    'See [drift](docs/integrity.md#drift) and ![x](changelog.d/img/a.png "t").'
  );
  const kept = '[a](https://example.com/x) [b](#here) [c](/docs/x.md) [d](mailto:a@b.invalid)';
  assert.equal(relink(kept, to), kept);
  assert.equal(relink('[ref]: ../SECURITY.md\n', to), '[ref]: SECURITY.md\n');
  assert.equal(relink('[x](../docs/a.md)', { from: 'docs', to: 'docs' }), '[x](../docs/a.md)');
  assert.equal(
    relink('[x](a.md)', { from: '', to: 'changelog.d' }),
    '[x](../a.md)',
    'and the other way'
  );
});

test("release: a fragment's relative links point from CHANGELOG.md at the top", (t) => {
  const top = mkdtempSync(join(tmpdir(), 'pxsig-changelog-links-'));
  t.after(() => rmSync(top, { recursive: true, force: true }));
  mkdirSync(join(top, 'changelog.d'));
  writeFileSync(
    join(top, 'changelog.d', 'drift.md'),
    '### Fixed\n\n- **Drift.** See [drift](../docs/integrity.md#drift).\n'
  );
  const { fragments, problems } = readFragments(top);
  assert.deepEqual(problems, []);
  const out = release(
    '# Changelog\n\n## Unreleased\n\n## 0.1.0\n',
    fragments,
    '0.2.0',
    '2026-01-01'
  );
  assert.match(out, /\[drift\]\(docs\/integrity\.md#drift\)/);
  assert.doesNotMatch(out, /\.\.\/docs/);
});
