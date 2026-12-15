/**
 * approve/log.mjs — `pxsig approve log` and `pxsig approve undo` (approve.mjs hands each its
 * context): the approvals by batch, and a batch's previous baselines put back.
 */
import { join } from 'node:path';
import {
  paths,
  readLog,
  record,
  sha256,
  traceLog,
  undo as undoBatch,
  undoEntries,
} from '../lib/approvals.mjs';
import { readReasons } from '../lib/decisions.mjs';
import { readJson, writeJson } from '../lib/files.mjs';
import { takeLock } from '../lib/lock.mjs';
import { ask, emit } from '../lib/term.mjs';
/** @import { LockHandle, ManifestEntry } from '../types.js' */
/** @import { UndoResult } from '../types/t2.js' */
/** @import { ReviewFile } from '../types/t5.js' */
/** @import { ApproveContext } from '../approve.mjs' */

/**
 * `pxsig approve log`: the approvals by batch; `--trace` adds the commit and the pull request.
 * @param {ApproveContext} cx
 */
export function logCommand(cx) {
  const { flags, format, P, fail } = cx;
  const log = readLog(P);
  // --trace (docs/cli.md): the commit that added a batch's lines and the PR that merged it, from
  // git. pxsig points at the trail; no log names a person (the commit and the PR say who).
  const trace = flags.trace ? traceLog(P) : null;
  if (flags.trace && !trace)
    fail('approve log --trace needs the approval log in a git repository', 2);
  /** @type {Map<string, { commits: Set<string>, prs: Set<string> }>} */
  const where = new Map();
  for (const t of trace ?? []) {
    const w = where.get(t.batch) ?? { commits: new Set(), prs: new Set() };
    w.commits.add(t.commit ?? 'not committed');
    if (t.pr) w.prs.add(`#${t.pr}`);
    where.set(t.batch, w);
  }
  // A reason stays on the machine where it was given (lib/decisions.mjs), found by any of the
  // batch's refs; a line written before 0.7.6 may still carry its own. A clean clone has none.
  const kept = readReasons(P);
  /** @type {Map<string, { batch: string, at: string, via: string, reason: string | null, n: number, commit?: string, pr?: string }>} */
  const batches = new Map();
  for (const l of log) {
    const b = batches.get(l.batch) ?? {
      batch: l.batch,
      at: l.at,
      via: l.via,
      reason: null,
      n: 0,
    };
    b.reason ??=
      (l.ref ? kept.get(l.ref) : undefined) ?? (typeof l.reason === 'string' ? l.reason : null);
    b.n++;
    batches.set(l.batch, b);
  }
  if (trace)
    for (const b of batches.values()) {
      const w = where.get(b.batch);
      b.commit = w ? [...w.commits].join(', ') : 'not committed';
      b.pr = w?.prs.size ? [...w.prs].join(', ') : '';
    }
  const rows = [...batches.values()].reverse().slice(0, Number(flags.limit) || 10);
  emit(
    format,
    [
      { h: 'Approvals', sub: `${log.length} entries in ${batches.size} batches` },
      rows.length
        ? {
            table: {
              cols: [
                { key: 'at', label: 'When' },
                { key: 'via', label: 'Via' },
                { key: 'n', label: 'Entries', right: true },
                ...(trace
                  ? [
                      { key: 'commit', label: 'Commit' },
                      { key: 'pr', label: 'PR' },
                    ]
                  : []),
                { key: 'reason', label: 'Reason' },
                { key: 'batch', label: 'Batch' },
              ],
              rows: rows.map((b) => ({
                ...b,
                at: b.at.replace('T', ' ').slice(0, 19),
                reason: b.reason ?? '',
              })),
            },
          }
        : { note: 'No approvals logged yet.' },
    ],
    rows
  );
  return;
}

/**
 * The command that re-checks a suite's entries after an undo.
 * @param {string} suite
 * @param {string[]} ids
 */
const recheck = (suite, ids) => `pxsig check --suite ${suite} --only ${ids.join(',')}`;

/**
 * `pxsig approve undo <batch>`: restore the baselines a batch replaced (a person, typed confirm).
 * @param {ApproveContext} cx
 */
export async function undoCommand(cx) {
  const { args, format, P, fail, run, manifest, needHuman } = cx;
  needHuman('approve undo');
  const batch = args[0] ?? fail('usage: approve undo <batch>  (see `approve log`)');
  const typed = await ask(
    `Restore the baselines batch ${batch} replaced? Type "UNDO" to continue: `
  );
  if (typed !== 'UNDO') fail('not confirmed: nothing was restored', 1);
  let lock;
  try {
    lock = await takeLock(P, { holder: 'approve undo' });
    lock.check();
  } catch (e) {
    // takeLock throws Errors: a LockError (with `exit` when it needs a person), or the fs error.
    fail(
      `${/** @type {Error} */ (e).message}. Undo writes baselines, so it needs the store to itself.`,
      /** @type {{ exit?: number }} */ (e).exit ?? 2
    );
  }
  // A width group's batch approved a suite's entries (serve/approve-batch.mjs): those count too.
  const every = undoEntries(P, manifest);
  const byId = new Map(every.stories.map((e) => [e.id, /** @type {ManifestEntry} */ (e)]));
  const before = new Map(every.stories.map((e) => [e.id, sha256(paths(P, e).sig)]));
  let res;
  try {
    res = undoBatch(P, every, batch);
  } catch (e) {
    /** @type {LockHandle} */ (lock).release();
    // undo throws Errors (no snapshot, no log line, an fs error).
    fail(/** @type {Error} */ (e).message, 2);
  }
  // `fail` exits (it never returns), which TypeScript cannot see through a destructured
  // parameter: past the two `try`s, `lock` and `res` are set, and the casts say so.
  for (const id of [
    .../** @type {UndoResult} */ (res).restored,
    .../** @type {UndoResult} */ (res).removed,
  ])
    // Ids undo restored or removed come from the manifest (`undo` refuses any other).
    record(P, /** @type {ManifestEntry} */ (byId.get(id)), {
      batch: `${batch}-undo`,
      via: 'undo',
      undo: {
        in: 'terminal',
        from: /** @type {UndoResult} */ (res).source === 'git' ? 'git' : 'snapshot',
      },
      before: before.get(id) ?? null,
    });
  const r = /** @type {UndoResult} */ (res);
  // A review wrote no baseline: its undo line voids it, restores nothing and needs no re-check.
  for (const id of r.unmarked)
    record(P, /** @type {ManifestEntry} */ (byId.get(id)), {
      batch: `${batch}-undo`,
      via: 'undo',
      kind: 'review',
      undo: { in: 'terminal', from: 'none' },
      before: before.get(id) ?? null,
    });
  // The dashboard's record of each review goes too: a review wrote no bytes, so a check would keep
  // it (lib/kept-decisions.mjs) and the inspector would read "Reviewed" over a voided review.
  if (r.unmarked.length) {
    const reviewPath = join(P.store.reports, 'review.json');
    // review.json is pxsig's own file: entry id → its decision.
    const rv = /** @type {ReviewFile | null} */ (readJson(reviewPath, null));
    const voided = r.unmarked.filter(
      (id) => rv?.[id]?.state === 'reviewed' && rv[id].batch === batch
    );
    for (const id of voided) delete (/** @type {ReviewFile} */ (rv)[id]);
    if (voided.length) writeJson(reviewPath, rv, { pretty: true });
  }
  /** @type {LockHandle} */ (lock).release();
  // A suite's entries, restored or moved to trash/, are re-checked in their suite (`pxsig check
  // --suite`), not here: the output, and `suiteRecheck` in --json, name the command.
  const own = r.restored.filter((id) => !every.suites.has(id));
  /** @type {Map<string, string[]>} */
  const bySuite = new Map();
  for (const id of [...r.restored, ...r.removed].filter((x) => every.suites.has(x))) {
    const s = /** @type {string} */ (every.suites.get(id));
    bySuite.set(s, [...(bySuite.get(s) ?? []), id]);
  }
  if (own.length) await run('check', { ids: own }).catch(() => null);
  emit(
    format,
    [
      // A batch of reviews only restores nothing: no "Restored 0" line.
      r.restored.length || r.removed.length || !r.unmarked.length
        ? {
            h: 'Restored',
            sub: `${/** @type {UndoResult} */ (res).restored.length} baselines from ${batch} (${/** @type {UndoResult} */ (res).source === 'git' ? 'git history' : 'local snapshot'})${/** @type {UndoResult} */ (res).removed.length ? ` · ${/** @type {UndoResult} */ (res).removed.length} first baselines moved to trash/` : ''}`,
          }
        : {},
      /** @type {UndoResult} */ (res).unmarked.length
        ? {
            h: 'Reviews taken back',
            sub: `${/** @type {UndoResult} */ (res).unmarked.length} from ${batch} · no baseline written`,
          }
        : {},
      /** @type {UndoResult} */ (res).unchanged.length
        ? {
            note: `Unchanged, nothing written or logged (already the approved bytes): ${/** @type {UndoResult} */ (res).unchanged.join(', ')}`,
          }
        : {},
      /** @type {UndoResult} */ (res).refused.length
        ? { h: 'Refused' }
        : own.length
          ? { note: 'Re-checked against the restored baselines.' }
          : bySuite.size
            ? {}
            : { note: 'Nothing to re-check.' },
      ...[...bySuite].map(([s, ids]) => ({
        note: `Undone in suite ${s}: re-check with \`${recheck(s, ids)}\``,
      })),
      /** @type {UndoResult} */ (res).refused.length
        ? { list: /** @type {UndoResult} */ (res).refused.map((x) => `${x.id} — ${x.why}`) }
        : {},
    ],
    bySuite.size
      ? {
          ...r,
          suiteRecheck: [...bySuite].map(([suite, ids]) => ({
            suite,
            ids,
            command: recheck(suite, ids),
          })),
        }
      : res
  );
  if (/** @type {UndoResult} */ (res).refused.length) process.exit(1);
  return;
}
