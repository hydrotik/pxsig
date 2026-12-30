/**
 * person.mjs — pxsig's CLI as a person at a terminal runs it: TTYs (a preload, as a file URL for
 * Windows), no CI and no assistant markers.
 */
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { detectAgent } from '../src/lib/agents.mjs';
import { rustBin, testEnv, testHome } from './fixture.mjs';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
/** A URL no pxsig server answers on. */
export const NO_SERVER = 'http://127.0.0.1:1';

/**
 * Run `src/<script> …args` in `cwd` as a person would, with `input` on stdin and `url` as
 * PXSIG_URL, `env` added to its environment. Async, so a server in this process can answer the
 * CLI. `out` is stdout and stderr in the order they arrived.
 * @param {string} cwd a fixture's repository: the preload is written there
 * @param {string[]} args
 * @param {{ input?: string, url?: string, script?: string, timeout?: number, env?: Record<string, string> }} [opts]
 * @returns {Promise<{ status: number | null, stdout: string, stderr: string, out: string }>}
 */
export function asPerson(
  cwd,
  args,
  { input = '', url = NO_SERVER, script = 'cli.mjs', timeout = 60_000, env: extra = {} } = {}
) {
  const preload = join(cwd, 'tty-preload.mjs');
  if (!existsSync(preload))
    writeFileSync(preload, 'process.stdin.isTTY = true;\nprocess.stdout.isTTY = true;\n');
  /** @type {Record<string, string | undefined>} */
  const env = {
    ...testEnv(testHome),
    PXSIG_URL: url,
    PXSIG_BIN: rustBin,
    PXSIG_FORMAT: 'plain',
    ...extra,
  };
  delete env.CI;
  for (let a = detectAgent(env); a; a = detectAgent(env)) delete env[a.variable];
  const child = spawn(
    process.execPath,
    ['--import', pathToFileURL(preload).href, join(src, script), ...args],
    { cwd, env, timeout }
  );
  let stdout = '';
  let stderr = '';
  let out = '';
  child.stdout.on('data', (d) => ((stdout += d), (out += d)));
  child.stderr.on('data', (d) => ((stderr += d), (out += d)));
  child.stdin.end(input);
  return new Promise((ok) => child.on('close', (status) => ok({ status, stdout, stderr, out })));
}
