#!/usr/bin/env node
/**
 * screens-container.mjs — runs scripts/screens-check.mjs in pxsig's container, the image pinned in
 * docker/screens-image.json, so pxsig's own baselines are rendered the same way on every machine.
 *
 *   pnpm screens:check [--project pxsig|plain] [--build <dir>] [--only <feature,…>] [--no-live] [--repeat <n>]
 *                      [--update --kind environment]   (a person at a terminal: lib/screens-retake.mjs)
 *
 * The checkout is mounted at its own path (pnpm's links stay valid) and the check runs as the
 * calling user, so what it writes in the project's store (packages/dashboard/.pxsig, or with
 * `--project plain` packages/dashboard/plain/.pxsig, lib/screens-project.mjs) belongs to them. The image's engine
 * and Playwright are used (PXSIG_BIN, PXSIG_PLAYWRIGHT), the checkout's pxsig sources and
 * dependencies (`pnpm install` first). Needs Docker. Exit: screens-check's (0 or 1 only with the
 * check.json that run wrote), or 2: Docker failed, the check crashed, or this script did.
 *
 * The live screens' workspace is staged here, on the host, first (scripts/live/stage.mjs: the
 * container has no pnpm), unless `--no-live`, a fixtures-only project or an `--only` that names no
 * live feature.
 *
 * PXSIG_LIVE_BIN: a Linux build of this checkout's engine, inside the checkout (the container sees
 * it at the same path). Every screen's verdict is made by it, and the live screens run on it (the
 * screens and release workflows build it). Unset, the image's engine is used, which predates the
 * color rule (0.7.7): screens-check refuses its verdicts (exit 2) rather than pass a color change.
 *
 * The image always runs as linux/amd64, CI's architecture (PLATFORM), also on an arm64 machine
 * (Apple silicon, emulated): its arm64 variant renders other pixels (docs/container.md). An arm64
 * copy already pulled under the pinned digest is not replaced (Docker refuses): the run stops with
 * the command that removes it (platformProblem).
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asMain, checkExit, reportStamp } from './lib/crash.mjs';
import { projectOfArgs } from './lib/screens-project.mjs';
import { FEATURES } from './live/flows.mjs';
import { personProblem, retakeFlags } from './lib/screens-retake.mjs';
import { stageLive } from './live/stage.mjs';
import { headerLine, STARTED_ENV, stepFormat } from './lib/screens-progress.mjs';

/**
 * Whether these screens-check arguments run the live screens (and so need the staged workspace).
 * @param {string[]} args
 */
export function wantsLive(args) {
  const repo = fileURLToPath(new URL('..', import.meta.url));
  if (args.includes('--no-live') || projectOfArgs(repo, args).fixturesOnly) return false;
  const i = args.indexOf('--only');
  if (i < 0) return true;
  const named = (args[i + 1] ?? '').split(',').map((x) => x.trim());
  return FEATURES.some((f) => named.includes(f.id));
}

/** The pinned image, as docker/screens-image.json names it. */
export function pinnedImage(/** @type {string} */ repo) {
  const { image } = /** @type {{ image?: unknown }} */ (
    JSON.parse(readFileSync(join(repo, 'docker', 'screens-image.json'), 'utf8'))
  );
  if (
    typeof image !== 'string' ||
    !/^ghcr\.io\/hydrotik\/pxsig:[^@\s]+@sha256:[0-9a-f]{64}$/.test(image)
  )
    throw new Error(
      'docker/screens-image.json: image must be ghcr.io/hydrotik/pxsig:<tag>@sha256:<digest>'
    );
  return image;
}

/** `docker <args>`, its output as text. */
export const dockerText = (/** @type {string[]} */ args) => {
  const r = spawnSync('docker', args, { encoding: 'utf8' });
  return { status: r.status, stdout: String(r.stdout ?? '') };
};

/** The platform the image runs as, everywhere: CI's. */
export const PLATFORM = 'linux/amd64';

/**
 * Why the pinned image cannot run as PLATFORM here, or null: a copy pulled for another platform
 * under the same digest, which `docker run --platform` would try to replace and fail on.
 * @param {string} image
 * @param {(args: string[]) => { status: number | null, stdout: string }} docker
 */
export function platformProblem(image, docker) {
  const r = docker(['image', 'inspect', '--format', '{{.Os}}/{{.Architecture}}', image]);
  const local = r.status === 0 ? r.stdout.trim() : '';
  if (!local || local === PLATFORM) return null;
  return `the local copy of the pinned image is ${local}, and the screens render as ${PLATFORM} (CI's): remove it with \`docker image rm ${image}\`, then run this again`;
}

/**
 * The `docker run` arguments.
 * @param {{ image: string, repo: string, user: string | null, args: string[], liveBin?: string | null, script?: string, tty?: boolean, input?: boolean, gitHead?: string | null, startedAt?: number | null }} o
 *   user `uid:gid`, or null where there is none (Windows); liveBin: the live screens' engine;
 *   script: what runs in the image (scripts/parity-check.mjs runs there too); tty: a terminal for
 *   the check's output (its steps' spinners, lib/screens-progress.mjs); input: the caller's
 *   terminal passed through as well (`--update`, which asks the person at it to type a phrase);
 *   gitHead: the checkout's short HEAD for the approval log (a worktree's git is not mounted);
 *   startedAt: when Docker was started, in ms, for the check's "Container started" line
 */
export function dockerArgs({
  image,
  repo,
  user,
  args,
  liveBin = null,
  script = 'scripts/screens-check.mjs',
  tty = false,
  input = false,
  gitHead = null,
  startedAt = null,
}) {
  return [
    'run',
    '--platform',
    PLATFORM,
    '--rm',
    ...(input ? ['-i'] : []),
    ...(tty || input ? ['-t'] : []),
    '--init',
    '--ipc=host',
    ...(user ? ['--user', user] : []),
    '-e',
    'HOME=/tmp',
    '-e',
    'CI',
    ...(liveBin ? ['-e', `PXSIG_LIVE_BIN=${liveBin}`] : []),
    ...(gitHead ? ['-e', `PXSIG_SCREENS_GIT_HEAD=${gitHead}`] : []),
    ...(startedAt ? ['-e', `${STARTED_ENV}=${startedAt}`] : []),
    '-v',
    `${repo}:${repo}`,
    '-w',
    repo,
    image,
    'node',
    script,
    ...args,
  ];
}

if (asMain(import.meta.url, 'screens')) {
  const repo = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
  const user = process.getuid && process.getgid ? `${process.getuid()}:${process.getgid()}` : null;
  // --update: refused here, before Docker, as the container cannot see who started it.
  const retaking = retakeFlags(process.argv.slice(2));
  const refusal = retaking.problem ?? (retaking.update ? personProblem() : null);
  if (refusal) {
    console.error(`[screens] ${refusal}`);
    process.exit(retaking.problem ? 2 : 3);
  }
  const image = pinnedImage(repo);
  const problem = platformProblem(image, dockerText);
  if (problem) {
    console.error(`[screens] ${problem}`);
    process.exit(2);
  }
  // The run's first line (lib/screens-progress.mjs).
  const format = stepFormat();
  if (format !== 'json')
    console.error(`${headerLine(format, image, PLATFORM)}${format === 'pretty' ? '\n' : ''}`);
  // A staging failure is setup (2), never a screen to review.
  if (wantsLive(process.argv.slice(2)))
    await stageLive().catch((/** @type {Error} */ e) => {
      console.error(`[screens] staging the live screens failed: ${e.message}`);
      process.exit(2);
    });
  // The run's report, to tell its verdict from a crash that left none (lib/crash.mjs).
  const report = join(
    projectOfArgs(repo, process.argv.slice(2)).dir,
    '.pxsig',
    'reports',
    'check.json'
  );
  const before = reportStamp(report);
  // In plain output the container's start is a step of its own; its end is the check's first line.
  if (format === 'plain') console.error('Starting the container…');
  const r = spawnSync(
    'docker',
    dockerArgs({
      image,
      repo,
      user,
      args: process.argv.slice(2),
      liveBin: process.env.PXSIG_LIVE_BIN ? resolve(process.env.PXSIG_LIVE_BIN) : null,
      tty: format === 'pretty',
      input: retaking.update,
      startedAt: Date.now(),
      gitHead: retaking.update
        ? spawnSync('git', ['-C', repo, 'rev-parse', '--short', 'HEAD'], {
            encoding: 'utf8',
          }).stdout?.trim() || null
        : null,
    }),
    { stdio: 'inherit' }
  );
  if (r.error) {
    console.error(`[screens] docker: ${r.error.message}`);
    process.exit(2);
  }
  // 125–127: Docker itself failed (no daemon, no image), not the check; 0 or 1 with no new
  // check.json: the check crashed. Either is an error (2), never screens to review.
  const { code, why } = checkExit(r.status, before, reportStamp(report));
  if (why) console.error(`[screens] the check failed (${why}): an error, not a screen to review`);
  process.exit(code);
}
