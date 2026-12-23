#!/usr/bin/env node
/**
 * cli.mjs — `pxsig`: the harness from a shell, for people and for agents.
 *
 * Commands, their flags, exits and examples: help/commands.json (`pxsig help`, `pxsig <command>
 * --help`).
 *
 * Projects: read commands (status, list, stale, a11y, history, doctor) run over every project with
 * --all, and by default when the workspace has several and none is chosen (by --project or the
 * current folder); their rows then carry the project. Every other command needs one project.
 * --workspace (or PXSIG_WORKSPACE) picks the workspace for every command and what they start.
 *
 * Same answers as the MCP server (it runs the same tool code in-process), rendered by lib/term.mjs:
 * a styled terminal view on a TTY, Markdown when piped (Claude Code, Codex, CI), JSON with --json.
 * Exit: 0 ok · 1 problems found (check / stale / doctor) · 2 usage or setup error (an unknown flag
 * included) · 3 needs a person at a terminal.
 * Over several projects, the worst exit wins.
 * Warn mode (lib/enforcement.mjs): `check`, `doctor`, `stale` and `approve verify` take
 * `--enforce[=gate,…]` (anyone) and `--warn[=gate,…]` (a person at a terminal); a gate the committed
 * config sets to warn exits `advisoryExit` (0) where it alone would have failed, and says so. A real
 * failure in another project still beats an advisory exit.
 * Per-entry approve / reject stays in the dashboard and Storybook panel, where a person sees the images.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { badNumberLines, parseArgs, unknownFlagLines, unknownFlags } from './lib/args.mjs';
import {
  engineVersion,
  flagLayer,
  PXSIG_VERSION,
  rustBinary,
  setFlagLayer,
} from './lib/workspace.mjs';
import { uiContractVersion } from './report.mjs';
import { pickFormat } from './lib/term.mjs';
import { cliContext } from './cli/context.mjs';
import { readCommands } from './cli/read.mjs';
import { checkCommands } from './cli/check.mjs';
import { projectCommands } from './cli/project.mjs';
import { toolCommands } from './cli/tools.mjs';
import { reactCommands } from './cli/react.mjs';

// --- args --------------------------------------------------------------------------------------
const { positional, flags } = parseArgs(process.argv.slice(2));
const format = pickFormat(flags);
const [command = 'status', ...rest] = positional;
const CMD = process.env.PXSIG_CMD ?? 'pxsig';
// A flag no command takes, or a number flag with no number, is a usage error (exit 2), with the
// nearest known flag: either would otherwise change what runs without anyone noticing. `cat`
// passes its flags to the engine, which checks them itself.
if (command !== 'cat') {
  const lines = [
    ...unknownFlagLines(unknownFlags(process.argv.slice(2))),
    ...badNumberLines(flags),
  ];
  if (lines.length) {
    process.stderr.write(`${lines.join('\n')}\n`);
    process.exit(2);
  }
}
// `pxsig --version` / `pxsig version`: this CLI, the engine it would run and the UI contract.
if (flags.version === true || command === 'version') {
  let engine = null;
  try {
    engine = engineVersion(rustBinary());
  } catch {
    // no engine for this platform: reported as null / "not found"
  }
  const versions = { pxsig: PXSIG_VERSION, engine, contract: uiContractVersion() };
  process.stdout.write(
    pickFormat(flags) === 'json'
      ? `${JSON.stringify(versions)}\n`
      : `pxsig ${PXSIG_VERSION} (engine ${engine ?? 'not found'}, UI contract ${versions.contract ?? 'unknown'})\n`
  );
  process.exit(0);
}
const here = dirname(fileURLToPath(import.meta.url));
// --workspace applies to everything: this process, the tools it calls and the commands it starts.
if (typeof flags.workspace === 'string') process.env.PXSIG_WORKSPACE = resolve(flags.workspace);
// Config flags (--storybook-url, --grid, …) are the top config layer for every project opened here.
setFlagLayer(flagLayer(flags));
const project =
  typeof flags.project === 'string' ? flags.project : (process.env.PXSIG_PROJECT ?? undefined);

// --- commands ------------------------------------------------------------------------------------
const cli = cliContext({ flags, positional, format, command, rest, CMD, here, project });
const { fail } = cli;
const commands = {
  ...readCommands(cli),
  ...checkCommands(cli),
  ...projectCommands(cli),
  ...toolCommands(cli),
  ...reactCommands(cli),
};

if (flags.help || command === '--help') commands.help();
else if (!(/** @type {Record<string, (() => unknown) | undefined>} */ (commands)[command]))
  fail(`unknown command "${command}" — try: ${Object.keys(commands).join(', ')}`);
else
  try {
    // checked on the line above: `command` names one
    await /** @type {Record<string, () => unknown>} */ (commands)[command]();
  } catch (e) {
    // Setup errors (no workspace, no project, unreadable config) and anything unexpected: exit 2.
    fail(/** @type {Error} */ (e).message, 2);
  }
