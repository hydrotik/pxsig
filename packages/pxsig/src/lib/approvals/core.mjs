/** The approval trail (approvals.mjs): hashes, the snapshot before a write, the log line. */
import { createHash, randomBytes } from 'node:crypto';
import { execFile, spawnSync } from '../spawn.mjs';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { appendLine, fault, readLines } from '../files.mjs';
import { agentName } from '../agents.mjs';
import { keepReason } from '../decisions.mjs';
import { PXSIG_VERSION } from '../workspace.mjs';

/**
 * A masks change as an approval line keeps it: each kind's selectors, every kind present.
 * @param {Partial<import('../../types/run.js').MasksChanged>} ch
 * @returns {import('../../types/run.js').MasksChanged}
 */
export const maskDiff = (ch) => ({
  added: ch.added ?? [],
  removed: ch.removed ?? [],
  grew: ch.grew ?? [],
  moved: ch.moved ?? [],
  count: ch.count ?? [],
});
/** @import { ApprovalLine, Project } from '../../types.js' */
/** @import { ApprovalProject, EntryPaths, RecordOptions } from '../../types/t2.js' */

/**
 * A file's sha256, or null when it does not exist.
 * @param {string} path
 */
export const sha256 = (path) =>
  existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : null;

/**
 * @param {ApprovalProject} P
 * @param {EntryPaths} entry
 * @returns {{ latestPng: string, sig: string, log: string, history: string }}
 */
export function paths(P, entry) {
  return {
    latestPng: join(P.store.latest, `${entry.id}.png`),
    sig: resolve(P.workspaceRoot, entry.sig),
    log: P.store.approvals,
    history: P.store.history,
  };
}

/**
 * @param {string} root
 * @param {string[]} args
 */
const git = (root, ...args) =>
  spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' }).stdout?.trim() ?? '';
/**
 * The short HEAD `record` logs as `gitHead`, read without blocking: the server starts it before
 * the engine call and passes it in. The same string as `record` reads ('' outside a repository).
 * @param {string} root
 * @returns {Promise<string>}
 */
export const headOf = (root) =>
  new Promise((ok) => {
    execFile('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }, (_, out) =>
      ok(String(out ?? '').trim())
    );
  });
/**
 * A log line with the pxsig version that wrote it, never a `by` (no log names a person: the commit
 * and the pull request that add a line say who), and `agent` when this process carries an
 * assistant's marker (lib/agents.mjs; docs/agents.md#what-a-marker-changes): the assistant's name,
 * never a person's. A decision a
 * person made through the dashboard link or the CLI carries none: the CLI refuses under a marker,
 * so a server started under an assistant would otherwise mark a person's decisions with the
 * assistant that started it.
 * @type {ReadonlySet<string | undefined>}
 */
export const PERSON_VIA = new Set(['dashboard', 'cli']);
/**
 * @template {{ via?: string, by?: unknown }} L
 * @param {L} line
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ person?: boolean }} [options]
 */
export const stamp = (line, env = process.env, { person = PERSON_VIA.has(line.via) } = {}) => {
  const { by: _by, ...rest } = line;
  const agent = person ? null : agentName(env);
  return { ...rest, ...(agent ? { agent } : {}), pxsig: PXSIG_VERSION };
};
/**
 * A decision's reference: opaque and random (12 bytes), unique, with nothing derivable in it (no
 * time, host, user or entry). Every decision carries one: the approval and a11y logs keep it, and
 * the reason a rejection gives stays beside it in the store's git-ignored reports/ only. Nothing
 * sends it anywhere.
 */
export const decisionRef = () => `d_${randomBytes(12).toString('base64url')}`;
/** An ISO time as a batch name holds it: `-` for `:` and `.`. */
const STAMP = String.raw`\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z`;
/** How a decision came, as pxsig names its batches: the request's `via`, or the command's. */
const VIAS = ['cli', 'dashboard', 'mcp', 'adopt', 'prune', 'check-update', 'screens-update'];
/**
 * The shape of every batch name pxsig makes, and the only one the server keeps from a request:
 * `newBatch` (`<time>-<via>`), `migrateBatch` (`migrate-<time>`), each with `-undo` per undo.
 */
export const BATCH_RE = new RegExp(
  `^(?:${STAMP}-(?:${VIAS.join('|')})|migrate-${STAMP})(?:-undo)*$`
);
/** @param {string} via */
export const newBatch = (via) => `${new Date().toISOString().replace(/[:.]/g, '-')}-${via}`;

/**
 * When a batch started, from its name (`newBatch`: an ISO time with `-` for `:` and `.`); else null.
 * @param {string} batch
 */
export function batchTime(batch) {
  const m = /^(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d)-(\d{3})Z/.exec(batch);
  return m ? Date.parse(`${m[1]}:${m[2]}:${m[3]}.${m[4]}Z`) : null;
}
/** @param {string} at the migration's ISO time */
export const migrateBatch = (at) => `migrate-${at.replace(/[:.]/g, '-')}`;
/**
 * A batch name a request sent, kept only when pxsig made it (`BATCH_RE`, at most 80 characters):
 * else null, and the server names the batch itself. A client cannot log free text as a batch.
 * @param {unknown} v
 */
export const ownBatch = (v) =>
  typeof v === 'string' && v.length <= 80 && BATCH_RE.test(v) ? v : null;

/**
 * Copy the current baseline aside before it is overwritten.
 * @param {ApprovalProject} P
 * @param {EntryPaths} entry
 * @param {string} batch
 */
export function snapshot(P, entry, batch) {
  const p = paths(P, entry);
  const dir = join(p.history, batch);
  mkdirSync(dir, { recursive: true });
  if (existsSync(p.sig)) copyFileSync(p.sig, join(dir, `${entry.id}.psig`));
  fault('after-snapshot');
  return { before: sha256(p.sig) };
}

/**
 * Log an approval. The line carries no reason: a reason given goes to the store's git-ignored
 * reports/ beside the line's `ref` (lib/decisions.mjs), when `ignored` says reports/ is.
 * @param {ApprovalProject & Pick<Project, 'config'>} P
 * @param {EntryPaths} entry
 * @param {RecordOptions} options
 */
export function record(
  P,
  entry,
  {
    batch,
    via,
    reason = null,
    ignored = false,
    before,
    kind = null,
    passed,
    masks,
    undo,
    person,
    gitHead,
    after,
    group,
    viewed,
  }
) {
  const p = paths(P, entry);
  fault('after-psig');
  const line = stamp(
    {
      at: new Date().toISOString(),
      id: entry.id,
      via,
      batch,
      ref: decisionRef(),
      kind,
      ...(passed ? { passed: true } : {}),
      gitHead: gitHead ?? git(P.workspaceRoot, 'rev-parse', '--short', 'HEAD'),
      before,
      after: after ?? sha256(p.sig),
      // An approval of a masks change: its own kind, and what changed (selectors only).
      ...(masks ? { kind: 'masks', masks: maskDiff(masks) } : {}),
      ...(undo ? { undo } : {}),
      // A width group's approval: one line per width, each with the group and whether it was viewed.
      ...(group ? { group, viewed: viewed === true } : {}),
    },
    process.env,
    { person: person ?? PERSON_VIA.has(via) }
  );
  appendLine(p.log, line);
  if (reason)
    keepReason(P, { ref: line.ref, log: 'approvals', id: entry.id, batch, via, reason }, ignored);
  return line;
}

/**
 * The logged approvals; a torn line (a write cut short by a crash) is left out: see `tornLines`.
 * The log is pxsig's own (`record`, `pxsig migrate`), so every complete line is an ApprovalLine.
 * @param {{ store: { approvals: string } }} P
 * @returns {ApprovalLine[]}
 */
export const readLog = (P) => /** @type {ApprovalLine[]} */ (readLines(P.store.approvals).lines);

/**
 * Lines of the approval log a crash cut short, `{ line, text }` (integrity code `log-torn`).
 * @param {{ store: { approvals: string } }} P
 */
export const tornLines = (P) => readLines(P.store.approvals).torn;

/**
 * A file's bytes at a git revision, or null. Works from the file's own folder (any repo root).
 * @param {string} file
 * @param {string} rev
 * @returns {Buffer | null}
 */
export function gitShow(file, rev) {
  const r = spawnSync('git', ['-C', dirname(file), 'show', `${rev}:./${basename(file)}`], {
    maxBuffer: 256 * 1024 * 1024,
  });
  // No `encoding`: Node returns stdout as a Buffer.
  return r.status === 0 ? /** @type {Buffer} */ (r.stdout) : null;
}
