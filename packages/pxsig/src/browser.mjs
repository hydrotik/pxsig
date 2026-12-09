/**
 * browser.mjs — `pxsig browser start|stop|status`: Playwright's browser in the pxsig container image,
 * for this machine's checks and dashboard (docs/container.md, mode (ii)).
 *
 *   pxsig browser start [--image tag] [--port 3000] [--platform linux/amd64|linux/arm64]
 *   pxsig browser stop
 *   pxsig browser status
 *
 * `start` runs `playwright run-server` in the image, published on 127.0.0.1 only, and records the
 * endpoint, the image and its digest in node_modules/.cache/pxsig/browser.json. Checks and
 * `pxsig serve` then render there with `--browser <ws>` (or PXSIG_BROWSER_WS, or
 * capture.browserEndpoint); Storybook and the engine stay on this machine. These three commands are
 * the only ones that start `docker` (docs/platforms.md); without the docker CLI they stop with a
 * setup error (exit 2) and nothing else in pxsig changes.
 *
 * Without `--platform` (or `capture.browserPlatform`) Docker picks the image's variant for this
 * machine: arm64 natively on Apple silicon, whose renders can differ slightly from CI's x64 ones.
 * `--platform linux/amd64` runs the amd64 variant (emulated there), as CI renders.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from './lib/spawn.mjs';
import { writeAtomic } from './lib/files.mjs';
import { browserFile, PXSIG_VERSION, resolvePeer } from './lib/workspace.mjs';
/** @import { Flags, PeerBase, Project } from './types.js' */
/** @import { Block, BrowserRecordFile, Docker, DockerResult } from './types/t4.js' */
/**
 * browser.json with its `platform`: `--platform` / `capture.browserPlatform`, null (absent before
 * 0.7.8) for Docker's default.
 * @typedef {BrowserRecordFile & { platform?: string | null }} BrowserRecord
 */

export const IMAGE_REPO = 'ghcr.io/hydrotik/pxsig';
const SUBS = ['start', 'stop', 'status'];
/** The values of `--platform` and `capture.browserPlatform`: the image's two variants. */
export const PLATFORMS = ['linux/amd64', 'linux/arm64'];
const USAGE =
  'browser start [--image tag] [--port 3000] [--platform linux/amd64|linux/arm64] | stop | status';

/** What `Platform` says with no `--platform`: Docker picks the variant. */
const DOCKER_DEFAULT = "Docker's default (this machine's architecture)";

const setupError = (/** @type {string} */ m) => Object.assign(new Error(m), { exit: 2 });

/**
 * `docker <args>` through lib/spawn.mjs: `{ status, stdout, stderr, missing }`.
 * @param {string[]} args
 * @param {Parameters<typeof spawnSync>[2]} [opts] spawn options (lib/spawn.mjs)
 * @returns {DockerResult}
 */
export function dockerRunner(args, opts = {}) {
  const r = spawnSync('docker', args, { encoding: 'utf8', ...opts });
  return {
    status: r.status,
    stdout: String(r.stdout ?? ''),
    stderr: String(r.stderr ?? ''),
    // A spawn error carries the errno code (ENOENT: no such program).
    missing: /** @type {{ code?: unknown } | undefined} */ (r.error)?.code === 'ENOENT',
    error: r.error ?? null,
  };
}

/**
 * The docker CLI answers and its daemon runs, else a setup error naming which is missing.
 * @param {Docker} docker
 */
function needDocker(docker) {
  const r = docker(['version', '--format', '{{.Server.Version}}']);
  if (r.missing)
    throw setupError(
      'the docker CLI is not installed (or not on PATH): `pxsig browser` runs the browser in the pxsig container image (docs/container.md). Without it, checks render with the browser on this machine, as before'
    );
  if (r.error) throw setupError(`docker could not start: ${r.error.message}`);
  if (r.status !== 0)
    throw setupError(
      `docker is installed but its daemon is not answering (${r.stderr.trim().split('\n')[0] || 'no server'}): start Docker, then run this again`
    );
}

const mm = (/** @type {string | null | undefined} */ v) =>
  String(v ?? '')
    .split('.')
    .slice(0, 2)
    .join('.');

/**
 * The Playwright version this project resolves, or null.
 * @param {PeerBase} P
 * @returns {string | null}
 */
export function projectPlaywright(P) {
  if (!P) return null;
  try {
    return (
      // Playwright's package.json: its `version` is a string.
      /** @type {{ version?: string }} */ (
        JSON.parse(readFileSync(resolvePeer(P, 'playwright/package.json'), 'utf8'))
      ).version ?? null
    );
  } catch {
    return null;
  }
}

/**
 * The Playwright versions an image is built for with each pxsig release (lib/playwright-versions.json,
 * which the image workflow reads and the npm package ships).
 * @returns {string[]}
 */
export const builtPlaywrights = () =>
  /** @type {{ versions: string[] }} */ (
    JSON.parse(readFileSync(new URL('./lib/playwright-versions.json', import.meta.url), 'utf8'))
  ).versions;

/** @param {string} v */
const patchOf = (v) => Number(v.split('.')[2]) || 0;

/**
 * The image for this pxsig and the project's Playwright: `ghcr.io/hydrotik/pxsig:<pxsig>-pw<built>`,
 * where `<built>` is the built version with the project's major.minor (Playwright needs only that
 * to match a browser server), the highest patch when several. Null without a Playwright; a setup
 * error when no built version has its major.minor.
 * @param {string | null} playwright the project's
 * @param {string[]} [built]
 */
export function defaultImage(playwright, built = builtPlaywrights()) {
  if (!playwright) return null;
  const same = built.filter((v) => mm(v) === mm(playwright));
  if (!same.length)
    throw setupError(
      `pxsig ${PXSIG_VERSION}'s release images have no Playwright ${mm(playwright)} (this project resolves ${playwright}); they have Playwright ${built.join(', ')}. Use one of those in the project, or pass --image <tag> (docs/container.md)`
    );
  const v = same.reduce((a, b) => (patchOf(b) > patchOf(a) ? b : a));
  return `${IMAGE_REPO}:${PXSIG_VERSION}-pw${v}`;
}

/**
 * @param {string} root
 * @returns {BrowserRecord | null}
 */
export function readRecord(root) {
  const f = browserFile(root);
  try {
    // browser.json, as `start` below wrote it.
    return existsSync(f)
      ? /** @type {BrowserRecord | null} */ (JSON.parse(readFileSync(f, 'utf8')))
      : null;
  } catch {
    return null;
  }
}

/**
 * Is the recorded container running? (false when docker does not know it.)
 * @param {Docker} docker
 * @param {{ container: string }} rec
 */
function running(docker, rec) {
  const r = docker(['inspect', '--format', '{{.State.Running}}', rec.container]);
  if (r.status !== 0) return false;
  return r.stdout.trim() === 'true';
}

/**
 * The platform to run the image as: `--platform`, else the project's `capture.browserPlatform`,
 * else null (Docker's choice: this machine's architecture). Anything but PLATFORMS is a setup error.
 * @param {Flags} flags
 * @param {Project | null} P
 * @returns {string | null}
 */
export function browserPlatform(flags, P) {
  const fromFlag = flags.platform !== undefined;
  const v = fromFlag ? flags.platform : (P?.config?.capture?.browserPlatform ?? null);
  if (v === null) return null;
  if (typeof v === 'string' && PLATFORMS.includes(v)) return v;
  const what = fromFlag ? '--platform' : 'capture.browserPlatform';
  throw setupError(
    `${what} must be ${PLATFORMS.join(' or ')} (got ${v === true ? 'no value' : `"${v}"`})`
  );
}

/**
 * The OS/architecture of the local copy of `image` (`linux/arm64`), or null when there is none.
 * @param {Docker} docker
 * @param {string} image
 */
function localPlatform(docker, image) {
  const r = docker(['image', 'inspect', '--format', '{{.Os}}/{{.Architecture}}', image]);
  const v = r.status === 0 ? r.stdout.trim() : '';
  return /^[a-z0-9]+\/[a-z0-9]+$/.test(v) ? v : null;
}

/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Run the subcommand. `root`: the workspace root (browser.json lives there). `P`: the project, for
 * its Playwright version (optional). Returns `{ blocks, data, exit }`; throws `{ exit: 2 }` errors.
 * `arch`: this machine's CPU (process.arch), for the note on an arm64 machine.
 * @param {{ sub?: string, flags?: Flags, root?: string | null, P?: Project | null, docker?: Docker, waitMs?: number, CMD?: string, arch?: string }} opts
 */
export async function browserCommand({
  sub = 'status',
  flags = {},
  root,
  P = null,
  docker = dockerRunner,
  waitMs = 60_000,
  CMD = 'pxsig',
  arch = process.arch,
}) {
  if (!SUBS.includes(sub)) throw setupError(`usage: ${USAGE} (got "${sub}")`);
  if (!root)
    throw setupError(
      'no workspace here: run it inside the repository (pxsig.workspace.json or pxsig.config.json)'
    );
  const rec = readRecord(root);
  const pw = projectPlaywright(P);

  if (sub === 'status') {
    if (!rec)
      return {
        blocks: [
          { h: 'Browser', sub: 'none recorded' },
          { note: 'Checks launch the browser on this machine.' },
          { next: [[`${CMD} browser start`, 'run it in the pxsig container image']] },
        ],
        data: { running: false, record: null },
        exit: 0,
      };
    needDocker(docker);
    const up = running(docker, rec);
    /** @type {Block[]} */
    const blocks = [
      { h: 'Browser', sub: up ? 'running' : 'stopped' },
      {
        kv: [
          ['Endpoint', rec.ws],
          ['Image', rec.image],
          ['Digest', rec.digest ?? 'unknown'],
          ['Playwright', rec.playwright ?? 'unknown'],
          ['Platform', rec.platform ?? DOCKER_DEFAULT],
          ['Container', rec.name ?? rec.container],
        ],
      },
    ];
    if (pw && rec.playwright && mm(pw) !== mm(rec.playwright))
      blocks.push({
        note: `This project resolves Playwright ${pw}; the image has ${rec.playwright}. Playwright refuses a server on another major.minor.`,
        tone: 'bad',
      });
    blocks.push({
      next: up
        ? [
            [`${CMD} check --full --browser ${rec.ws}`, 'render there (with the server stopped)'],
            [`PXSIG_BROWSER_WS=${rec.ws} ${CMD} serve`, 'or start the server rendering there'],
            [`${CMD} browser stop`, 'stop it'],
          ]
        : [[`${CMD} browser start`, 'start it again']],
    });
    return { blocks, data: { running: up, record: rec, projectPlaywright: pw }, exit: 0 };
  }

  if (sub === 'stop') {
    if (!rec)
      return {
        blocks: [{ h: 'Browser', sub: 'none recorded' }, { note: 'Nothing to stop.' }],
        data: { stopped: false },
        exit: 0,
      };
    needDocker(docker);
    const r = docker(['stop', rec.container]);
    rmSync(browserFile(root), { force: true });
    const gone = r.status === 0 || /no such container/i.test(r.stderr);
    return {
      blocks: [
        { h: 'Browser', sub: gone ? 'stopped' : 'record removed' },
        ...(gone
          ? []
          : [{ note: `docker stop ${rec.container}: ${r.stderr.trim()}`, tone: 'warn' }]),
      ],
      data: { stopped: gone, record: rec },
      exit: 0,
    };
  }

  // start
  const port = flags.port === undefined || flags.port === true ? 3000 : Number(flags.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw setupError(`--port must be a port number (got "${flags.port}")`);
  const image = typeof flags.image === 'string' && flags.image ? flags.image : defaultImage(pw);
  if (!image)
    throw setupError(
      `no Playwright resolves in this project, so the image tag is unknown: pass --image ${IMAGE_REPO}:<pxsig>-pw<playwright>`
    );
  const platform = browserPlatform(flags, P);
  needDocker(docker);
  if (rec && running(docker, rec)) {
    if (rec.image !== image || rec.port !== port || (rec.platform ?? null) !== platform)
      throw setupError(
        `a browser container is already running (${rec.image} on ${rec.ws}): \`${CMD} browser stop\` first`
      );
    return {
      blocks: [
        { h: 'Browser', sub: 'already running' },
        {
          kv: [
            ['Endpoint', rec.ws],
            ['Image', rec.image],
          ],
        },
      ],
      data: { record: rec, started: false },
      exit: 0,
    };
  }
  const name = `pxsig-browser-${port}`;
  // A container of that name left over (stopped, or from another checkout): remove it first.
  docker(['rm', '-f', name]);
  const run = docker(
    [
      'run',
      '-d',
      '--rm',
      '--init',
      '--name',
      name,
      '--label',
      'io.pxsig.browser=1',
      ...(platform ? ['--platform', platform] : []),
      '-p',
      `127.0.0.1:${port}:3000`,
      image,
      'playwright',
      'run-server',
      '--host',
      '0.0.0.0',
      '--port',
      '3000',
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] }
  );
  if (run.status !== 0 && platform) {
    // Docker keeps one copy per digest: with another platform's copy pulled under the pinned
    // digest, `run --platform` stops (exit 125, "cannot overwrite digest") instead of replacing it.
    const local = localPlatform(docker, image);
    if (local && local !== platform)
      throw setupError(
        `docker run --platform ${platform} ${image} failed (exit ${run.status}): the local copy of the image is ${local}, which Docker does not replace under the same digest. Remove it with \`docker image rm ${image}\`, then run this again`
      );
  }
  if (run.status !== 0)
    throw setupError(
      `docker run ${image} failed${run.stderr.trim() ? `: ${run.stderr.trim().split('\n').pop()}` : ''}`
    );
  // `split` returns at least one element, so `pop` returns a string.
  const container = /** @type {string} */ (run.stdout.trim().split('\n').pop());
  // Ready when the server says it listens.
  const until = Date.now() + waitMs;
  let ready = false;
  while (Date.now() < until) {
    const logs = docker(['logs', container]);
    if (/Listening on/i.test(logs.stdout + logs.stderr)) {
      ready = true;
      break;
    }
    if (!running(docker, { container })) break;
    await sleep(500);
  }
  if (!ready) {
    const logs = docker(['logs', container]);
    docker(['rm', '-f', container]);
    throw setupError(
      `the browser server in ${image} did not start${(logs.stdout + logs.stderr).trim() ? `: ${(logs.stdout + logs.stderr).trim().split('\n').pop()}` : ''}`
    );
  }
  const insp = docker([
    'image',
    'inspect',
    '--format',
    '{{json .RepoDigests}}|{{json .Config.Labels}}',
    image,
  ]);
  /** @type {string | null} */
  let digest = null;
  /** @type {Record<string, string>} */
  let labels = {};
  try {
    const [d, l] = insp.stdout.trim().split('|');
    // docker's `{{json .RepoDigests}}`: an array of strings (null when there are none).
    const digests = /** @type {string[] | null} */ (JSON.parse(d)) ?? [];
    digest =
      (
        digests.find((x) => x.startsWith(`${image.split(':')[0].split('@')[0]}@`)) ??
        digests[0] ??
        ''
      ).split('@')[1] ?? null;
    // `{{json .Config.Labels}}`: label → value (null when there are none).
    labels = /** @type {Record<string, string> | null} */ (JSON.parse(l)) ?? {};
  } catch {
    // a locally built image has no digest: recorded as unknown
  }
  const record = {
    ws: `ws://127.0.0.1:${port}/`,
    image,
    digest,
    revision: labels['org.opencontainers.image.revision'] ?? null,
    playwright:
      labels['io.pxsig.playwright'] ?? (image.match(/-pw(\d+\.\d+\.\d+)/) ?? [])[1] ?? null,
    pxsig: labels['io.pxsig.version'] ?? null,
    container,
    name,
    port,
    platform,
    startedAt: new Date().toISOString(),
  };
  // Whole or not at all: a reader (a check starting) never sees half a record.
  writeAtomic(browserFile(root), JSON.stringify(record, null, 2) + '\n');
  /** @type {Block[]} */
  const blocks = [
    { h: 'Browser', sub: 'started' },
    {
      kv: [
        ['Endpoint', record.ws],
        ['Image', image],
        ['Digest', digest ?? 'unknown (a local image)'],
        ['Playwright', record.playwright ?? 'unknown'],
        ['Platform', platform ?? DOCKER_DEFAULT],
      ],
    },
  ];
  if (!platform && arch === 'arm64')
    blocks.push({
      note: `On this arm64 machine the image runs natively as linux/arm64; its renders can differ slightly from CI's on x64. To render as CI does: \`${CMD} browser stop\`, then \`${CMD} browser start --platform linux/amd64\` (emulated, slower).`,
    });
  if (pw && record.playwright && mm(pw) !== mm(record.playwright))
    blocks.push({
      note: `This project resolves Playwright ${pw}; the image has ${record.playwright}. Playwright refuses a server on another major.minor: use the image for ${pw}.`,
      tone: 'bad',
    });
  blocks.push({
    next: [
      [
        `${CMD} check --full --browser ${record.ws}`,
        'a full check rendered there (with the server stopped)',
      ],
      [
        `PXSIG_BROWSER_WS=${record.ws} ${CMD} serve`,
        'or start the server rendering there (dashboard re-checks too)',
      ],
      [`${CMD} browser stop`, 'stop it'],
    ],
  });
  return { blocks, data: { record, started: true, projectPlaywright: pw }, exit: 0 };
}
