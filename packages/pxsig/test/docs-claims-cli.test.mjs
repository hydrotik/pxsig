/**
 * docs-claims-cli.test.mjs — every `pxsig <command> [subcommand] [--flag…]` written as code on a
 * public page (docs-claims.mjs, publicDocs) against the CLI: the command is one of
 * src/help/commands.json's (or one of the engine's, crates/pxsig-cli/src/main.rs, which the docs
 * call "the engine's `pxsig pack`"), the subcommand is one of its subcommands, a `pxsig help` name
 * is a name help answers to, and each flag is one that command takes: its own, its subcommand's or
 * a global one. A wrong command or flag on a page fails here, not in a reader's terminal.
 *
 * An invocation is `pxsig` at the start of a code span or line, or after a runner (`npx`, `pnpm`,
 * `pnpm exec` or any `exec`, `yarn`, `bunx`, `dlx`, a workflow's `run:`), a `$ ` prompt or a shell
 * separator (`;`, `&`, `|`, `(`), followed by a lower-case word: `pnpm add -D pxsig
 * playwright` installs pxsig, and `pxsig • <scope>` is a title, not a command. A `# comment` in a
 * fenced block and Mermaid blocks are not read. `a|b` names alternatives; `<…>`, `[…]` and `…`
 * are placeholders.
 *
 *   node --test packages/pxsig/test/docs-claims-cli.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { helpNames, helpSource } from '../src/help.mjs';
import {
  ARG_FIELD,
  assertClean,
  codeOf,
  engineCommands,
  invocations,
  publicDocs,
  read,
  repo,
} from './docs-claims.mjs';
/** @import { Exception, Problem } from './docs-claims.mjs' */

/**
 * Invocations a page shows on purpose although the CLI does not take them, each with why.
 * @type {Exception[]}
 */
const EXCEPTIONS = [];

const placeholder = (/** @type {string} */ w) => /[<[{…$]|\.\.\./.test(w);
/** The `--flags` in some words (`[--json]` too). @param {string[]} ws */
const flagsOf = (ws) =>
  ws.flatMap((w) => [...w.matchAll(/(?:^|\[)--([a-z][a-z0-9-]*)/g)].map((x) => x[1]));

/**
 * Every invocation on `pages` that the CLI would not take.
 * @param {{ file: string, md: string }[]} pages
 * @returns {Problem[]}
 */
function cliProblems(pages) {
  const { global, commands } = helpSource();
  const engine = engineCommands();
  const names = new Set(helpNames());
  const globals = (global.flags ?? []).map((f) => f.name);
  /** @type {Problem[]} */
  const out = [];
  for (const { file, md } of pages)
    for (const { code, line, block, lang } of codeOf(md)) {
      if (lang === 'mermaid') continue;
      for (const [c, ...rest] of invocations(code, block)) {
        const text = `pxsig ${[c, ...rest].join(' ')}`;
        /** @param {string} what */
        const no = (what) => out.push({ file, line, text, what });
        if (c.startsWith('--')) {
          for (const f of flagsOf([c, ...rest]))
            if (!globals.includes(f)) no(`--${f} is not a global flag`);
          continue;
        }
        const cmd = commands[c];
        if (!cmd) {
          // cli.mjs answers `pxsig version` as `pxsig --version`.
          if (c === 'version') continue;
          const eng = engine.get(c);
          if (!eng) no(`no command "${c}"`);
          else
            for (const f of flagsOf(rest)) if (!eng.has(f)) no(`the engine's ${c} takes no --${f}`);
          continue;
        }
        let own = cmd;
        const first = rest[0];
        if (first && !first.startsWith('-') && !placeholder(first)) {
          if (c === 'help') {
            const name = rest
              .filter((w) => !w.startsWith('-'))
              .slice(0, 2)
              .join(' ');
            if (!names.has(name) && !names.has(first)) no(`help has no page "${name}"`);
          } else if (cmd.subcommands) {
            for (const s of first.split('|'))
              if (!cmd.subcommands[s]) no(`${c} has no subcommand "${s}"`);
            own = cmd.subcommands[first] ?? cmd;
          }
        }
        // `pxsig approve --reason …` with no subcommand named takes any of its subcommands' flags.
        const subs = own === cmd ? Object.values(cmd.subcommands ?? {}) : [];
        const known = new Set([
          ...globals,
          ...[cmd, own, ...subs].flatMap((e) => (e.flags ?? []).map((f) => f.name)),
        ]);
        for (const f of flagsOf(rest)) if (!known.has(f)) no(`--${f} is not a flag of ${c}`);
      }
    }
  return out;
}

test('every pxsig invocation on a public page is a command, subcommand and flags the CLI takes', () => {
  assert.match(read(repo, 'packages', 'pxsig', 'src', 'cli.mjs'), /command === 'version'/);
  assertClean(cliProblems(publicDocs()), EXCEPTIONS);
});

test('the check finds a wrong command, subcommand, flag or help name', () => {
  const md = [
    '`pxsig chek`, `pxsig check --changed --nope`, `pxsig approve aply`, `pxsig help nope`',
    '```sh',
    'pnpm exec pxsig baseline --env @f --nope # pxsig nope',
    'pxsig serve --port 1 && pxsig --verbose',
    '```',
  ].join('\n');
  assert.deepEqual(
    cliProblems([{ file: 'x.md', md }]).map((p) => `${p.line} ${p.what}`),
    [
      '1 no command "chek"',
      '1 --nope is not a flag of check',
      '1 approve has no subcommand "aply"',
      '1 help has no page "nope"',
      "3 the engine's baseline takes no --nope",
      '4 --verbose is not a global flag',
    ]
  );
});

test('the invocation reader: runners, placeholders and prose', () => {
  assert.deepEqual(invocations('pnpm exec pxsig check --changed', true), [['check', '--changed']]);
  assert.deepEqual(invocations('pnpm add -D pxsig playwright', true), []);
  assert.deepEqual(invocations('pxsig • <scope>', false), []);
  assert.deepEqual(invocations('pxsig browser start\\|stop', false), [['browser', 'start|stop']]);
  assert.deepEqual(invocations('pxsig check  # then pxsig serve', true), [['check']]);
  assert.deepEqual(invocations('run: npx pxsig check && pxsig report', true), [
    ['check'],
    ['report'],
  ]);
  assert.deepEqual(invocations('packages/pxsig src', false), []);
});

test('the clap field reader: doc lines, pub, Box, and no blow-up on a run of `///`', () => {
  /** @param {string} rs */
  const fields = (rs) => [...rs.matchAll(ARG_FIELD)].map((m) => [m[1], m[2], m[3], m[4]]);
  assert.deepEqual(fields('    #[arg(long)]\n    threads: usize,'), [
    ['arg', 'long', 'threads', 'usize'],
  ]);
  assert.deepEqual(
    fields(
      '#[arg(long, default_value = "x")]\n    /// One.\n    /// Two.\n    pub out_dir: String,'
    ),
    [['arg', 'long, default_value = "x"', 'out_dir', 'String']]
  );
  assert.deepEqual(fields('#[command(flatten)]\n    pub(crate) gate: Box<GateArgs>,'), [
    ['command', 'flatten', 'gate', 'GateArgs'],
  ]);
  assert.deepEqual(fields('#[arg(long)]\r\n    /// Doc.\r\n    quiet: bool,'), [
    ['arg', 'long', 'quiet', 'bool'],
  ]);
  // The input CodeQL flagged: `#[arg()]` and many `///`, no line break and no field.
  const t = performance.now();
  assert.deepEqual(fields(`#[arg()]${'///'.repeat(5000)}`), []);
  assert.ok(performance.now() - t < 1000, 'a run of /// is read in linear time');
});
