/** Undoing a batch (approvals.mjs): from its local snapshot, else from git. */
import { createHash } from 'node:crypto';
import { spawnSync } from '../spawn.mjs';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { writeAtomic } from '../files.mjs';
import { batchTime, gitShow, paths, readLog, sha256File } from './core.mjs';
import { checkManifest } from '../manifest-read.mjs';
/** @import { ManifestRoots } from '../manifest-read.mjs' */
/** @import { ApprovalLine, Project } from '../../types.js' */
/** @import { EntryPaths, UndoResult } from '../../types/t2.js' */

/**
 * The entries `pxsig approve undo` may restore: the project manifest's, then those of each suite
 * manifest in the store (`manifest.<suite>.json`) that it lacks, such as a width group's
 * (serve/approve-batch.mjs), with the suite each of those came from. An unreadable suite manifest
 * adds nothing; one with an unsafe id or `sig` is refused (lib/manifest-read.mjs).
 * @param {ManifestRoots} P
 * @param {{ stories: readonly EntryPaths[] }} manifest
 * @returns {{ stories: EntryPaths[], suites: Map<string, string> }}
 */
export function undoEntries(P, manifest) {
  const stories = [...manifest.stories];
  const seen = new Set(stories.map((e) => e.id));
  /** @type {Map<string, string>} */
  const suites = new Map();
  /** @type {string[]} */
  let files = [];
  try {
    files = readdirSync(P.store.root).sort();
  } catch {
    // no store: the project's manifest alone
  }
  for (const f of files) {
    const name = f.match(/^manifest\.(.+)\.json$/)?.[1];
    if (!name) continue;
    /** @type {{ stories?: EntryPaths[] }} */
    let m;
    try {
      // A suite manifest pxsig wrote (`pxsig manifest --suite`, docs/spec.md section 6).
      m = /** @type {{ stories?: EntryPaths[] }} */ (
        JSON.parse(readFileSync(join(P.store.root, f), 'utf8'))
      );
    } catch {
      continue;
    }
    // Undo writes baselines at these entries' paths: an unsafe id or sig is refused.
    checkManifest(P, m, join(P.store.root, f));
    for (const e of m.stories ?? [])
      if (!seen.has(e.id)) {
        seen.add(e.id);
        stories.push(e);
        suites.set(e.id, name);
      }
  }
  return { stories, suites };
}

/** @param {Buffer} b */
const sha256Bytes = (b) => createHash('sha256').update(b).digest('hex');

/**
 * Revisions to look for the pre-approval bytes in: the recorded HEAD first, then the file's history.
 * @param {string} file
 * @param {string | null | undefined} gitHead
 */
function candidateRevs(file, gitHead) {
  const r = spawnSync(
    'git',
    ['-C', dirname(file), 'log', '--format=%H', '-n', '200', '--', basename(file)],
    { encoding: 'utf8' }
  );
  const log = r.status === 0 ? r.stdout.split('\n').filter(Boolean) : [];
  return [...new Set([...(gitHead ? [gitHead] : []), ...log])];
}

/**
 * Restore every entry a batch approved (or only `ids` of them) to the baseline it replaced. Returns
 * `{ restored: [id], removed: [id], unmarked: [id], unchanged: [id], refused: [{ id, why }], source }`;
 * `source` is `history` (the local snapshot) or `git`. With neither available for an entry, it is
 * refused, never guessed. `unmarked`: reviews ("Mark reviewed") in the batch, which wrote no
 * baseline and restore none: their undo line voids them.
 * @param {Project} P
 * @param {{ stories: readonly EntryPaths[] }} manifest
 * @param {string} batch
 * @param {{ git?: boolean, ids?: string[] | null }} [options]
 * @returns {UndoResult}
 */
export function undo(P, manifest, batch, { git = true, ids: only = null } = {}) {
  /** @param {string} id */
  const keep = (id) => !only || only.includes(id);
  const log = readLog(P);
  const lines = log.filter((l) => l.batch === batch && keep(l.id));
  const dir = join(P.store.history, batch);
  const local = existsSync(dir);
  if (!local && !lines.length)
    throw new Error(`no snapshot and no approvals logged for batch ${batch}`);
  if (!local && !git) throw new Error(`no snapshot for batch ${batch} on this machine`);
  const byId = new Map(manifest.stories.map((s) => [s.id, s]));
  /** @type {UndoResult} */
  const out = {
    restored: [],
    removed: [],
    unmarked: [],
    unchanged: [],
    refused: [],
    source: local ? 'history' : 'git',
  };
  const trashDir = join(P.store.trash, `undo-${batch}`);
  /**
   * @param {string} file
   * @param {string} id
   */
  const toTrash = (file, id) => {
    const dest = join(trashDir, relative(P.workspaceRoot, file));
    mkdirSync(dirname(dest), { recursive: true });
    renameSync(file, dest);
    out.removed.push(id);
  };
  // The first line per id is the one that holds the pre-batch state.
  /** @type {Map<string, ApprovalLine>} */
  const first = new Map();
  for (const l of lines) if (!first.has(l.id)) first.set(l.id, l);
  /**
   * The later batch that approved the baseline `file` holds now, when one did: undoing this batch
   * would silently revert that approval. An undo of this batch itself does not count.
   * @param {string} id
   * @param {string} file
   */
  const approvedLater = (id, file) => {
    const l = first.get(id);
    if (!l || !existsSync(file)) return null;
    const now = sha256File(file);
    if (now === l.after) return null;
    const later = log.slice(log.indexOf(l) + 1);
    return later.find((x) => x.id === id && x.after === now && x.batch !== `${batch}-undo`) ?? null;
  };
  /** @type {Set<string>} */
  const snaps = local
    ? new Set(
        readdirSync(dir)
          .filter((n) => n.endsWith('.psig'))
          .map((n) => n.slice(0, -'.psig'.length))
          .filter(keep)
      )
    : new Set();
  const ids = new Set([...snaps, ...first.keys()]);
  for (const id of ids) {
    const entry = byId.get(id);
    if (!entry) {
      out.refused.push({ id, why: 'not in the manifest any more' });
      continue;
    }
    const file = paths(P, entry).sig;
    const l = first.get(id);
    const newer = approvedLater(id, file);
    if (newer) {
      out.refused.push({
        id,
        why: `approved again in batch ${newer.batch} after this one: undo that batch first`,
      });
      continue;
    }
    // A review ("Mark reviewed") wrote no baseline: its undo restores none, and its line voids it.
    if (l?.kind === 'review' && !snaps.has(id)) {
      out.unmarked.push(id);
      continue;
    }
    // A baseline written since the logged approval, outside pxsig (an edit, a checkout): refused.
    // Still the batch's bytes, or already the old ones (undone before): restored.
    if (l?.after && l.before != null && existsSync(file)) {
      const now = sha256File(file);
      if (now !== l.after && now !== l.before) {
        out.refused.push({ id, why: 'the baseline changed after this batch: not restoring it' });
        continue;
      }
    }
    // A snapshot with no log line in this batch: restored only for an approval a crash cut short
    // before its line, what `verify` lists as `interrupted` (lib/approvals.mjs): the batch started
    // at or after the entry's last log line, and its snapshot holds the bytes that line logged. The
    // bytes the crash wrote are not recorded, so an edit made after it cannot be told apart.
    if (snaps.has(id) && !l && existsSync(file)) {
      const last = log.findLast((x) => x.id === id);
      const t = batchTime(batch);
      if (
        !last?.after ||
        t == null ||
        !(t >= Date.parse(last.at)) ||
        sha256File(join(dir, `${id}.psig`)) !== last.after
      ) {
        out.refused.push({
          id,
          why: 'no approval was logged for it in this batch: not restoring it',
        });
        continue;
      }
      if (sha256File(file) === last.after) {
        // Already the bytes the log last approved: nothing to write, nothing to log.
        out.unchanged.push(id);
        continue;
      }
    }
    if (snaps.has(id)) {
      writeAtomic(file, readFileSync(join(dir, `${id}.psig`)));
      out.restored.push(id);
      continue;
    }
    if (!l) continue;
    if (l.before == null) {
      // A first baseline: undoing it removes the file, if it is still the one approved.
      if (!existsSync(file)) continue;
      if (l.after && sha256File(file) !== l.after)
        out.refused.push({ id, why: 'the baseline changed after this batch: not removing it' });
      else toTrash(file, id);
      continue;
    }
    if (local) {
      out.refused.push({ id, why: 'no snapshot of the old baseline in this batch' });
      continue;
    }
    let bytes = null;
    for (const rev of candidateRevs(file, l.gitHead)) {
      const b = gitShow(file, rev);
      if (b && sha256Bytes(b) === l.before) {
        bytes = b;
        break;
      }
    }
    if (!bytes) {
      out.refused.push({
        id,
        why: `no commit holds the old baseline (sha256 ${l.before.slice(0, 12)}…): not restoring it`,
      });
      continue;
    }
    writeAtomic(file, bytes);
    out.restored.push(id);
  }
  return out;
}
