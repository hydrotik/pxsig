#!/usr/bin/env node
/**
 * changelog.mjs — CHANGELOG.md from fragments, so pull requests never edit the same file.
 *
 *   node scripts/changelog.mjs check [--since <ref>]   # every fragment is well formed; with --since,
 *                                                     # also: the branch does not edit CHANGELOG.md
 *                                                     # (only a release/ branch may), and a branch
 *                                                     # that changes shipped code adds a fragment or
 *                                                     # says `Changelog: none` in a commit body
 *   node scripts/changelog.mjs preview                 # the Unreleased section the next release gets
 *   node scripts/changelog.mjs release <x.y.z> [--date YYYY-MM-DD]
 *                                                     # merge Unreleased and every fragment into a
 *                                                     # new version section; delete the fragments
 *
 * A fragment is `changelog.d/<topic>.md`: one or more `### <Heading>` sections (HEADINGS), each a
 * Markdown list, in the style of CHANGELOG.md. A release keeps the headings in HEADINGS order; within
 * one, the entries already under Unreleased come first, then the fragments by file name. Every
 * entry under Breaking changes and Behaviour changes carries a `To update:` line (what a consumer
 * does about it); a release collects them into "Upgrading from <previous version>" at its top.
 * Exit: 0 ok · 1 a problem (each one printed) · 2 usage.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { relink } from './lib/md-relink.mjs';
import { flags } from './lib/flags.mjs';
/** @import { Fragment } from './types.js' */

const root = fileURLToPath(new URL('..', import.meta.url));
export const DIR = 'changelog.d';
/** The section headings a fragment may use, in the order a release prints them. */
export const HEADINGS = [
  'Breaking changes',
  'Behaviour changes',
  'Added',
  'Changed',
  'Deprecated',
  'Removed',
  'Fixed',
  'Security',
  'Documentation',
  'Not yet',
];
const NAME = /^[a-z0-9][a-z0-9.-]*\.md$/;
/** The headings whose every entry says what a consumer does about it, in a `To update:` line. */
export const NEEDS_UPDATE = ['Breaking changes', 'Behaviour changes'];
// `To update: …` to the end of the entry, on its own line or as a nested list item.
const TO_UPDATE = /^\s*(?:[-*]\s+)?To update:\s*([\s\S]+)$/m;

/**
 * A section's entries: each top-level list item with its continuation lines.
 * @param {string} body
 */
export const entries = (body) =>
  body
    .split(/\n(?=[-*] )/)
    .map((e) => e.trim())
    .filter(Boolean);

/**
 * An entry's name: its bold lead (`**…**`), else its first sentence; without a final full stop.
 * @param {string} entry
 */
const lead = (entry) =>
  (/\*\*([\s\S]+?)\*\*/.exec(entry)?.[1] ?? entry.replace(/^[-*]\s+/, '').split(/(?<=\.)\s/)[0])
    .replace(/\s+/g, ' ')
    .replace(/\.$/, '');

/**
 * What a consumer does about an entry: the text after `To update:`, on one line; null when the
 * entry has none.
 * @param {string} entry
 */
export const toUpdate = (entry) => TO_UPDATE.exec(entry)?.[1].replace(/\s+/g, ' ').trim() ?? null;

/**
 * `{ sections: Map<heading, text>, problems: string[] }` for one fragment's text.
 * @param {string} text
 * @param {string} [label]
 * @returns {Fragment}
 */
export function parseFragment(text, label = 'fragment') {
  /** @type {Map<string, string>} */
  const sections = new Map();
  /** @type {string[]} */
  const problems = [];
  /** @type {string | null} */
  let heading = null;
  text.split(/\r?\n/).forEach((line, i) => {
    const h = /^###\s+(.+?)\s*$/.exec(line);
    if (h) {
      heading = h[1];
      if (!HEADINGS.includes(heading))
        problems.push(
          `${label}:${i + 1}: unknown heading "${heading}" (use one of: ${HEADINGS.join(', ')})`
        );
      else if (sections.has(heading))
        problems.push(`${label}:${i + 1}: "${heading}" appears twice`);
      sections.set(heading, '');
      return;
    }
    if (/^#{1,2}\s/.test(line) || /^#{4,}\s/.test(line))
      return problems.push(`${label}:${i + 1}: only "### <Heading>" sections belong in a fragment`);
    if (!line.trim()) {
      if (heading) sections.set(heading, `${sections.get(heading)}\n`);
      return;
    }
    if (!heading) return problems.push(`${label}:${i + 1}: text before the first "### <Heading>"`);
    sections.set(heading, `${sections.get(heading)}${line}\n`);
  });
  for (const [h, body] of sections) {
    sections.set(h, body.trim());
    if (!body.trim()) problems.push(`${label}: "${h}" has no entries`);
    else if (!/^[-*] /.test(body.trim())) problems.push(`${label}: "${h}" must be a list ("- …")`);
    else if (NEEDS_UPDATE.includes(h))
      for (const e of entries(body.trim()))
        if (!toUpdate(e))
          problems.push(
            `${label}: "${h}": "${lead(e)}" has no "To update:" line (what a consumer does about it, or "nothing to do" and why)`
          );
  }
  if (!sections.size && !problems.length)
    problems.push(`${label}: empty (add at least one "### <Heading>" section)`);
  return { sections, problems };
}

/**
 * Where the Unreleased section starts and ends in CHANGELOG.md, and its sections.
 * @param {string} text
 */
export function splitChangelog(text) {
  const start = text.indexOf('\n## Unreleased');
  if (start < 0) throw new Error('CHANGELOG.md has no "## Unreleased" section');
  const bodyStart = text.indexOf('\n', start + 1) + 1;
  const next = text.indexOf('\n## ', bodyStart - 1);
  const end = next < 0 ? text.length : next + 1;
  return {
    head: text.slice(0, bodyStart),
    unreleased: parseFragment(text.slice(bodyStart, end), 'CHANGELOG.md Unreleased'),
    tail: text.slice(end),
  };
}

/**
 * An empty Unreleased is fine; anything else follows the fragment rules.
 * @param {Fragment} u
 */
const unreleasedProblems = (u) => u.problems.filter((p) => !/: empty \(/.test(p));

/**
 * Sections of Unreleased and the fragments, merged in HEADINGS order, as Markdown.
 * @param {Map<string, string>[]} parts
 */
export function merge(parts) {
  /** @type {string[]} */
  const out = [];
  for (const h of HEADINGS) {
    const bodies = parts.map((p) => p.get(h)).filter(Boolean);
    if (bodies.length) out.push(`### ${h}\n\n${bodies.join('\n')}\n`);
  }
  return out.join('\n');
}

/**
 * Whether a `To update:` line asks no one to act, so "Upgrading from" lists it in its one
 * "Nothing to do" line: "nothing to do" alone, or with only a why after `.`, `:` or `;`. Not when
 * it names who has nothing to do ("nothing to do for the dashboard", "in the dashboard", "with the
 * addon of the same release"): the rest says what the others do. Nor when a clause after `;` starts
 * with to, if, when or with: the case in which someone acts.
 * @param {string} what the line, as `toUpdate` returns it
 */
export const nothingToDo = (what) =>
  /^nothing to do(?:[.:;]|$)/i.test(what) && !/;\s*(to|if|when|with)\b/i.test(what);

/**
 * "Upgrading from <previous>": every `To update:` line of the breaking and behaviour changes, as
 * a list at the top of a release's section; '' when there is none.
 * @param {Map<string, string>[]} parts
 * @param {string | null} previous the version before this one
 */
export function upgrading(parts, previous) {
  const lines = [];
  /** @type {string[]} */
  const none = [];
  for (const h of NEEDS_UPDATE)
    for (const p of parts)
      for (const e of entries(p.get(h) ?? '')) {
        const what = toUpdate(e);
        if (!what) continue;
        // One line for all of them, at the end.
        if (nothingToDo(what)) none.push(lead(e));
        else lines.push(`- **${lead(e)}.** ${what[0].toUpperCase()}${what.slice(1)}`);
      }
  if (none.length) lines.push(`- **Nothing to do:** ${none.join('; ')}.`);
  return lines.length
    ? `### Upgrading from ${previous ?? 'the previous version'}\n\n${lines.join('\n')}\n`
    : '';
}

/**
 * The newest released version in CHANGELOG.md's text after Unreleased, or null.
 * @param {string} tail
 */
export const previousVersion = (tail) => /^## (\d+\.\d+\.\d+\S*)/m.exec(tail)?.[1] ?? null;

/**
 * A release's sections: "Upgrading from …" first, then the headings in HEADINGS order.
 * @param {Map<string, string>[]} parts
 * @param {string | null} previous
 */
const releaseBody = (parts, previous) =>
  [upgrading(parts, previous), merge(parts)].filter(Boolean).join('\n');

/**
 * CHANGELOG.md after a release: an empty Unreleased, then the new version's section.
 * @param {string} changelog
 * @param {{ sections: Map<string, string> }[]} fragments
 * @param {string} version
 * @param {string} date
 */
export function release(changelog, fragments, version, date) {
  const { head, unreleased, tail } = splitChangelog(changelog);
  const bad = unreleasedProblems(unreleased);
  if (bad.length) throw new Error(bad.join('\n'));
  const parts = [unreleased.sections, ...fragments.map((f) => f.sections)];
  const body = merge(parts) && releaseBody(parts, previousVersion(tail));
  if (!body) throw new Error('nothing to release: Unreleased and changelog.d/ are both empty');
  return `${head}\n## ${version} - ${date}\n\n${body}\n${tail}`;
}

function fragmentFiles(dir = join(root, DIR)) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => n !== 'README.md' && !n.startsWith('.'))
    .sort();
}

/**
 * The fragments in `top`'s changelog.d/, parsed, with their relative links rewritten for
 * CHANGELOG.md at the top (lib/md-relink.mjs), where a release puts their text.
 * @param {string} [top] the checkout
 */
export function readFragments(top = root) {
  /** @type {string[]} */
  const problems = [];
  /** @type {{ name: string, sections: Map<string, string> }[]} */
  const fragments = [];
  for (const n of fragmentFiles(join(top, DIR))) {
    const label = `${DIR}/${n}`;
    if (!NAME.test(n)) {
      problems.push(`${label}: name it <topic>.md (lower case, digits, dots and dashes)`);
      continue;
    }
    const text = relink(readFileSync(join(top, DIR, n), 'utf8'), { from: DIR, to: '' });
    const f = parseFragment(text, label);
    problems.push(...f.problems);
    fragments.push({ name: n, sections: f.sections });
  }
  return { fragments, problems };
}

/** @param {string[]} a */
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();

/**
 * Why this branch may not carry its CHANGELOG.md edit, or null.
 * @param {string[]} changed
 * @param {string} branch
 */
export function directEdit(changed, branch) {
  if (!changed.includes('CHANGELOG.md')) return null;
  if (branch.startsWith('release/')) return null;
  return `CHANGELOG.md is edited on "${branch}": add a fragment in ${DIR}/ instead (only a release/ branch changes CHANGELOG.md, with \`node scripts/changelog.mjs release <version>\`)`;
}

/** Shipped code: a change here is one a user may notice, so it comes with a fragment. */
export const SHIPPED = [
  /^packages\/[^/]+\/src\//,
  /^packages\/storybook-addon\/[^/]+\.(mjs|cjs)$/,
  /^crates\/[^/]+\/src\//,
];
/** A commit body line that says a change needs no fragment (a refactor, a test). */
export const NO_FRAGMENT = /^Changelog: none\s*$/m;

/**
 * Why this branch needs a fragment it does not add, or null: it changes shipped code, adds or
 * edits no `changelog.d/<topic>.md`, and no commit message has the line `Changelog: none`.
 * @param {string[]} changed the branch's changed files
 * @param {string[]} fragments the fragments it added or modified
 * @param {string[]} messages its commit messages
 * @param {string} branch
 */
export function missingFragment(changed, fragments, messages, branch) {
  if (branch.startsWith('release/')) return null;
  const code = changed.filter((f) => SHIPPED.some((re) => re.test(f)));
  if (!code.length) return null;
  if (fragments.some((f) => f.startsWith(`${DIR}/`) && f !== `${DIR}/README.md`)) return null;
  if (messages.some((m) => NO_FRAGMENT.test(m))) return null;
  return `shipped code changed (${code.slice(0, 3).join(', ')}${code.length > 3 ? `, +${code.length - 3} more` : ''}) with no fragment in ${DIR}/: add one (${DIR}/README.md), or, when a user cannot notice the change (a refactor, a test), put the line "Changelog: none" in a commit message body`;
}

/** @param {string} ref */
function baseOf(ref) {
  try {
    return git('merge-base', ref, 'HEAD');
  } catch {
    // a shallow clone (CI): compare with the ref itself, which on a pull request is the base branch
    return ref;
  }
}

/**
 * The files changed between `base` and HEAD. The revisions go before `--`: after it, git reads
 * them as paths (the diff is then the working tree's, empty in CI).
 * @param {string} base
 * @param {{ filter?: string, paths?: string[] }} [opts] `--diff-filter` letters; limit to these paths
 * @param {string} [cwd]
 */
export const changedSince = (base, { filter, paths } = {}, cwd = root) =>
  execFileSync(
    'git',
    [
      'diff',
      '--name-only',
      ...(filter ? [`--diff-filter=${filter}`] : []),
      base,
      'HEAD',
      ...(paths ? ['--', ...paths] : []),
    ],
    { cwd, encoding: 'utf8' }
  )
    .trim()
    .split('\n')
    .filter(Boolean);

const USAGE =
  'usage: node scripts/changelog.mjs check [--since <ref>] | preview | release <x.y.z> [--date YYYY-MM-DD]';

/**
 * @param {string[]} problems
 * @returns {never}
 */
function fail(problems) {
  console.error(`[changelog] ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}

/** @param {string[]} args */
function run(args) {
  const [command, ...rest] = args;
  const { values, positionals } = flags(
    rest,
    { since: { type: 'string' }, date: { type: 'string' } },
    USAGE,
    { positionals: true }
  );
  const path = join(root, 'CHANGELOG.md');
  if (command === 'check') {
    const { fragments, problems } = readFragments();
    try {
      problems.push(...unreleasedProblems(splitChangelog(readFileSync(path, 'utf8')).unreleased));
    } catch (e) {
      // splitChangelog throws an Error; readFileSync a Node system error (an Error too).
      problems.push(/** @type {Error} */ (e).message);
    }
    const since = values.since;
    if (since) {
      const branch = process.env.GITHUB_HEAD_REF || git('rev-parse', '--abbrev-ref', 'HEAD');
      const base = baseOf(since);
      const changed = changedSince(base);
      const why = directEdit(changed, branch);
      if (why) problems.push(why);
      const messages = git('log', '--format=%B%x00', `${base}..HEAD`).split('\0');
      const added = changedSince(base, { filter: 'AM', paths: [DIR] });
      const missing = missingFragment(changed, added, messages, branch);
      if (missing) problems.push(missing);
    }
    if (problems.length) fail(problems);
    return console.log(`[changelog] ok · ${fragments.length} fragment(s)`);
  }
  if (command === 'preview') {
    const { fragments, problems } = readFragments();
    if (problems.length) fail(problems);
    const { unreleased, tail } = splitChangelog(readFileSync(path, 'utf8'));
    const parts = [unreleased.sections, ...fragments.map((f) => f.sections)];
    return process.stdout.write(
      `## Unreleased\n\n${merge(parts) ? releaseBody(parts, previousVersion(tail)) : '(nothing yet)\n'}`
    );
  }
  if (command === 'release') {
    const version = positionals[0];
    if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version ?? '')) {
      console.error('usage: node scripts/changelog.mjs release <x.y.z> [--date YYYY-MM-DD]');
      process.exit(2);
    }
    const date = values.date ?? new Date().toISOString().slice(0, 10);
    const { fragments, problems } = readFragments();
    if (problems.length) fail(problems);
    let next;
    try {
      next = release(readFileSync(path, 'utf8'), fragments, version, date);
    } catch (e) {
      // release() throws an Error; readFileSync a Node system error (an Error too).
      fail(/** @type {Error} */ (e).message.split('\n'));
    }
    writeFileSync(path, next);
    for (const f of fragments) unlinkSync(join(root, DIR, f.name));
    return console.log(
      `[changelog] ${version}: ${fragments.length} fragment(s) merged into CHANGELOG.md; add the release's summary paragraph under its heading`
    );
  }
  console.error(USAGE);
  process.exit(2);
}

// Imported (by its test) for the pure functions: run nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  run(process.argv.slice(2));
