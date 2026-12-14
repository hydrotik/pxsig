/**
 * cli/init.mjs — `pxsig init`: set a package up, for a person and for an agent (lib/init/).
 *
 * - A person at a terminal is asked each question in turn, the default in brackets (Enter keeps
 *   it); `--yes` keeps every default without asking. CI, piped output, an assistant and `--json`
 *   are never asked: every question takes its default.
 * - An agent answers with `--answers <file.json>`, `--set key=value` or the older flags, and reads
 *   the questions with `--plan` (`--json` for data); `--plan` writes nothing. Its answers may only
 *   fill keys the config does not have, never a person-only one (questions.mjs refuses them, and
 *   the refusal names what the person runs instead).
 * - A new config is written. An existing one gets only its missing keys: shown, then written after
 *   a typed `yes` (a person, even with `--write`) or with `--write` (nobody asked; `--json` is
 *   never a person, so agent rules apply to it even at a terminal); otherwise
 *   nothing in it changes, as before. The next steps printed never repeat this run's answers.
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { initProject } from '../lib/setup.mjs';
import { CONFIG_FILE, findWorkspace } from '../lib/workspace.mjs';
import { readJsonFile } from '../lib/workspace/core.mjs';
import { ask, emit, humanAtTerminal } from '../lib/term.mjs';
import { insidePath, relPath } from '../lib/paths.mjs';
import { applyOps, getPath, plan, resolveAnswers } from '../lib/init/questions.mjs';
import { detectSetup } from '../lib/init/detect.mjs';
import {
  askPerson,
  candidateLines,
  changeLines,
  isPerson,
  newConfig,
  setPairs,
  unreadKeys,
} from '../lib/init/session.mjs';

/** @import { CliError } from '../types/t6.js' */
/** @import { CliContext } from './context.mjs' */

/** @param {CliContext} cli */
export async function initCommand(cli) {
  const { flags, format, rest, CMD, here } = cli;
  /** @type {CliContext['fail']} */
  const fail = cli.fail;
  const dir = resolve(rest[0] ?? '.');
  let wsRoot = null;
  try {
    const ws = findWorkspace({ cwd: dir });
    if (ws.file) wsRoot = ws.root;
  } catch {
    // no workspace above: a single-package project
  }
  // The folder under the current one by its path, else by its name: never absolute (it names the user).
  const under = insidePath(process.cwd(), dir);
  const shownDir = under && under !== '.' ? under : basename(dir);
  /** @param {string} p a file init wrote, shown (and in --json) the same way */
  const shown = (p) => insidePath(process.cwd(), p) ?? `${shownDir}/${relPath(dir, p)}`;

  const exists = existsSync(join(dir, CONFIG_FILE));
  /** @type {Record<string, unknown> | null} an existing config that does not parse is left alone */
  let config = {};
  if (exists)
    try {
      const c = readJsonFile(join(dir, CONFIG_FILE));
      config =
        c && typeof c === 'object' && !Array.isArray(c)
          ? /** @type {Record<string, unknown>} */ (c)
          : null;
    } catch {
      config = null;
    }
  // A person: at a terminal, and not asking for --json. A run with --json is never one, even at a
  // terminal: it is what a program reads, so an agent driving a terminal gets the agent's rules
  // (absent, non-person-only keys only) and no write skips the typed yes.
  const person = isPerson({ human: humanAtTerminal(), format });
  const schema = /** @type {Record<string, unknown>} */ (
    JSON.parse(readFileSync(join(dirname(here), 'schema', 'project.json'), 'utf8'))
  );
  const asking = Boolean(person && !flags.yes && config);
  const input = {
    config: config ?? {},
    dirName: basename(dir),
    detected: detectSetup({ dir, config: config ?? {} }),
    skip: unreadKeys(schema),
    // nobody asked and no --yes: the widths are a person's choice (R12), so Enter leaves them out
    ...(asking || flags.yes ? {} : { undecided: ['capture.widths'] }),
  };

  /** @type {Record<string, unknown>} */
  let answers = {};
  try {
    if (flags.answers !== undefined) {
      if (typeof flags.answers !== 'string') fail('usage: --answers needs a file');
      const a = readJsonFile(resolve(flags.answers));
      if (!a || typeof a !== 'object' || Array.isArray(a))
        fail('--answers: the file must hold an object of key → answer');
      answers = { .../** @type {Record<string, unknown>} */ (a) };
    }
    /** @param {string} k */
    const s = (k) => (typeof flags[k] === 'string' ? flags[k] : undefined);
    // the flags init took before the questions, each the answer to one
    const older = {
      name: s('name'),
      label: s('label'),
      srcRoot: s('src'),
      'storybook.url': s('storybook-url'),
      'storybook.configDir': s('storybook-config'),
      'storybook.staticDir': s('storybook-static'),
      'store.layout': s('layout'),
    };
    answers = {
      ...answers,
      ...Object.fromEntries(Object.entries(older).filter(([, v]) => v !== undefined)),
      ...(flags.set !== undefined ? setPairs(process.argv.slice(2)) : {}),
    };
    // a bad answer, or a key that is not a question, stops here before anything is asked
    resolveAnswers({ ...input, answers });
  } catch (e) {
    fail(/** @type {Error} */ (e).message, /** @type {CliError} */ (e).exit ?? 2);
  }

  if (flags.plan) {
    const p = plan({ ...input, answers });
    return emit(
      format,
      [
        {
          h: 'pxsig init --plan',
          sub: `${shownDir} · ${exists ? 'existing config' : 'new config'}`,
        },
        {
          table: {
            cols: [
              { key: 'key', label: 'Key' },
              { key: 'ask', label: 'Question' },
              { key: 'def', label: 'Default' },
              { key: 'who', label: 'Person only' },
            ],
            rows: p.questions
              .filter((q) => q.applies !== false)
              .map((q) => ({
                key: q.key,
                ask: q.ask,
                def: JSON.stringify(q.default) ?? '',
                who: q.personOnly ? 'yes' : q.personOnlyWhen ? `when ${q.personOnlyWhen}` : 'no',
              })),
          },
        },
        { note: 'nothing written' },
      ],
      { existing: exists, undecided: input.undecided ?? [], ...p }
    );
  }

  if (asking)
    answers = await askPerson({
      input,
      answers,
      onlyMissing: exists,
      ask,
      say: (line) => process.stdout.write(`${line}\n`),
    });
  /** @type {ReturnType<typeof resolveAnswers>} */
  let r;
  try {
    r = resolveAnswers({ ...input, answers, agent: !person });
  } catch (e) {
    fail(/** @type {Error} */ (e).message, 2);
  }
  // An existing config: its missing keys, after a person's typed yes (--write never skips it), or
  // with --write when nobody is asked.
  const ops = config ? r.ops : [];
  const confirms = person;
  let write = !exists || (Boolean(flags.write) && !confirms);
  if (exists && ops.length && confirms) {
    process.stdout.write(
      `\nChanges to ${CONFIG_FILE}:\n${changeLines(ops)
        .map((l) => `  ${l}\n`)
        .join('')}`
    );
    write = (await ask('Type yes to write them: ')).toLowerCase() === 'yes';
  }
  let wrote;
  try {
    wrote = initProject({
      dir,
      workspaceRoot: wsRoot,
      ...(exists ? { patch: write ? ops : null } : { config: newConfig(ops) }),
    });
  } catch (e) {
    fail(/** @type {Error} */ (e).message, /** @type {CliError} */ (e).exit ?? 2);
  }
  const written = !exists || (write && ops.length > 0);
  // The Storybook folders this run recorded because it found them (no answer named them).
  const found = input.detected.storybook ?? {};
  /** @param {'configDir' | 'staticDir'} k */
  const recorded = (k) =>
    written &&
    answers[`storybook.${k}`] === undefined &&
    ops.some((o) => o.op === 'set' && o.key === `storybook.${k}` && o.value === found[k])
      ? (found[k] ?? null)
      : null;
  const detected = { configDir: recorded('configDir'), staticDir: recorded('staticDir') };
  // the config as it is now
  const now = !exists ? newConfig(ops) : written ? applyOps(input.config, ops) : input.config;
  const staticDir = getPath(now, 'storybook.staticDir');
  const served = typeof staticDir === 'string' ? staticDir : null;
  const assistant = r.actions.includes('setup-assistant');
  // the widths found and left to a person, with the commands that set them
  const widths = input.detected.widths;
  const open =
    input.undecided &&
    widths?.suggestion.length &&
    answers['capture.widths'] === undefined &&
    getPath(now, 'capture.widths') === undefined
      ? [{ key: 'capture.widths', suggestion: widths.suggestion, candidates: widths.candidates }]
      : [];
  // The next steps never repeat this run's answers (a refused one would reach the config through
  // the person who runs them): each names one thing. The folder only by a path under the current
  // one; a folder elsewhere by its name, in the why (a ../ path can name the user).
  const inside =
    rest[0] !== undefined && under && under !== '.'
      ? ` ${/^[\w./,:@+-]+$/.test(under) ? under : `'${under.replaceAll("'", `'\\''`)}'`}`
      : '';
  const elsewhere = rest[0] !== undefined && !under ? ` (in ${basename(dir)})` : '';
  const proposed = exists && ops.length > 0 && !write;
  /** @type {string[][]} */
  const next = [
    ...(proposed && confirms
      ? [[`${CMD} init${inside}`, `answer the questions again${elsewhere}`]]
      : []),
    ...open.flatMap((u) => [
      [
        `${CMD} init${inside} --set ${u.key}=${u.suggestion.join(',')} --write`,
        `set the suggested widths${elsewhere}`,
      ],
      [
        `${CMD} init${inside} --yes`,
        `at a terminal: take every default, the suggested widths included${elsewhere}`,
      ],
    ]),
    [
      `${CMD} manifest`,
      served
        ? `list the stories to check (the running Storybook, else the build in ${served})`
        : 'list the stories to check (Storybook must be running)',
    ],
    [`${CMD} check --full`, 'render and check them'],
    ...(assistant && !person ? [[`${CMD} setup assistant`, 'set the coding assistant up']] : []),
  ];
  emit(
    format,
    [
      { h: 'pxsig init', sub: shownDir },
      wrote.length ? { list: wrote.map(shown) } : { note: 'already set up: nothing written' },
      ...(config
        ? []
        : [{ note: `${CONFIG_FILE} does not parse as an object: left as it is`, tone: 'warn' }]),
      ...(ops.length
        ? [
            { h: proposed ? `Settings to add (not written)` : 'Settings' },
            { list: changeLines(ops) },
          ]
        : []),
      ...(proposed && !confirms
        ? [{ note: 'Not written: the same command with --write writes them.' }]
        : []),
      ...(proposed && confirms ? [{ note: `Not written: ${CONFIG_FILE} is unchanged.` }] : []),
      ...r.refused.map((x) => ({ note: `${x.key} not written: ${x.say}`, tone: 'warn' })),
      ...(detected.configDir
        ? [{ note: `found ${detected.configDir}/: recorded as storybook.configDir` }]
        : []),
      ...(detected.staticDir
        ? [
            {
              note: `found ${detected.staticDir}/: recorded as storybook.staticDir, served when nothing answers at storybook.url`,
            },
          ]
        : []),
      ...open.map((u) => ({
        note: `${candidateLines(u.candidates).join('\n')}\nWidths not set: a person picks them.`,
      })),
      { next },
    ],
    {
      wrote: wrote.map(shown),
      detected,
      changes: ops,
      written,
      refused: r.refused,
      undecided: open,
      next: next.map(([cmd, why]) => ({ cmd, why })),
      actions: r.actions,
    }
  );
  if (assistant && person && format !== 'json') {
    const { setupCommand } = await import('../setup.mjs');
    const s = await setupCommand({
      step: 'assistant',
      flags: {},
      person,
      ask,
      show: (blocks) => emit(format, blocks, null),
      CMD,
    });
    emit(format, s.blocks, s.data);
    process.exitCode = s.exit;
  }
}
