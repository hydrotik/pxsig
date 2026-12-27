/**
 * approve/log.mjs — `pxsig approve log` and `pxsig approve undo` (approve.mjs hands each its
 * context): the approvals by batch, and a batch's previous baselines put back.
 */
import {
  paths,
  readLog,
  record,
  sha256File,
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
/** @import { CheckReport } from '../types/t4.js' */
/** @import { CheckToolResult } from '../types/t6.js' */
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
 * Re-check the entries an undo restored in the main manifest, and the note that says how it went.
 * Each id needs a row written since the re-check started in `reportPath` (the main check.json):
 * a check that threw, timed out, queued nothing, or ended without writing a report (killed, a
 * crash) leaves an old row, and the note names the error and the command that re-checks them.
 * @param {ApproveContext['run']} run
 * @param {string[]} ids
 * @param {string} reportPath
 * @returns {Promise<string>}
 */
export async function recheckRestored(run, ids, reportPath) {
  const t0 = Date.now();
  const again = `; run \`pxsig check ${ids.join(' ')}\``;
  /** @type {CheckToolResult} */
  let res;
  try {
    res = /** @type {CheckToolResult} */ (await run('check', { ids }));
  } catch (e) {
    return `Not re-checked: ${e instanceof Error ? e.message : String(e)}${again}`;
  }
  if (res?.timedOut) return `Not re-checked: the check is still running${again}`;
  // check.json, as pxsig writes it: a row's `checkedAt` is when its verdict was made.
  const rows = /** @type {CheckReport | null} */ (readJson(reportPath, null))?.rows ?? [];
  const fresh = new Set(
    rows.filter((r) => r.checkedAt && Date.parse(r.checkedAt) >= t0).map((r) => r.id)
  );
  const missed = ids.filter((id) => !fresh.has(id));
  if (!missed.length) return 'Re-checked against the restored baselines.';
  const why = res?.note ? ` (${res.note})` : '';
  return `Not re-checked: no new result for ${missed.join(', ')}${why}${again}`;
}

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
  /** @type {LockHandle} */
  let lock;
  try {
    lock = await takeLock(P, { holder: 'approve undo' });
    lock.check();
  } catch (e) {
    // takeLock throws Errors: a LockError (with `exit` when it needs a person), or the fs error.
    cx.fail(
      `${/** @type {Error} */ (e).message}. Undo writes baselines, so it needs the store to itself.`,
      /** @type {{ exit?: number }} */ (e).exit ?? 2
    );
  }
  // A width group's batch approved a suite's entries (serve/approve-batch.mjs): those count too.
  const every = undoEntries(P, manifest);
  const byId = new Map(every.stories.map((e) => [e.id, /** @type {ManifestEntry} */ (e)]));
  const before = new Map(every.stories.map((e) => [e.id, sha256File(paths(P, e).sig)]));
  /** @type {UndoResult} */
  let res;
  try {
    res = undoBatch(P, every, batch);
  } catch (e) {
    lock.release();
    // undo throws Errors (no snapshot, no log line, an fs error).
    cx.fail(/** @type {Error} */ (e).message, 2);
  }
  for (const id of [...res.restored, ...res.removed])
    // Ids undo restored or removed come from the manifest (`undo` refuses any other).
    record(P, /** @type {ManifestEntry} */ (byId.get(id)), {
      batch: `${batch}-undo`,
      via: 'undo',
      undo: {
        in: 'terminal',
        from: res.source === 'git' ? 'git' : 'snapshot',
      },
      before: before.get(id) ?? null,
    });
  // A review wrote no baseline: its undo line voids it, restores nothing and needs no re-check.
  for (const id of res.unmarked)
    record(P, /** @type {ManifestEntry} */ (byId.get(id)), {
      batch: `${batch}-undo`,
      via: 'undo',
      kind: 'review',
      undo: { in: 'terminal', from: 'none' },
      before: before.get(id) ?? null,
    });
  // The dashboard's record of each review goes too: a review wrote no bytes, so a check would keep
  // it (lib/kept-decisions.mjs) and the inspector would read "Reviewed" over a voided review.
  if (res.unmarked.length) {
    const reviewPath = P.store.review;
    // review.json is pxsig's own file: entry id → its decision.
    const rv = /** @type {ReviewFile | null} */ (readJson(reviewPath, null));
    const voided = res.unmarked.filter(
      (id) => rv?.[id]?.state === 'reviewed' && rv[id].batch === batch
    );
    for (const id of voided) delete (/** @type {ReviewFile} */ (rv)[id]);
    if (voided.length) writeJson(reviewPath, rv, { pretty: true });
  }
  lock.release();
  // A suite's entries, restored or moved to trash/, are re-checked in their suite (`pxsig check
  // --suite`), not here: the output, and `suiteRecheck` in --json, name the command.
  const own = res.restored.filter((id) => !every.suites.has(id));
  /** @type {Map<string, string[]>} */
  const bySuite = new Map();
  for (const id of [...res.restored, ...res.removed].filter((x) => every.suites.has(x))) {
    const s = /** @type {string} */ (every.suites.get(id));
    bySuite.set(s, [...(bySuite.get(s) ?? []), id]);
  }
  const checked = own.length ? await recheckRestored(run, own, P.store.check()) : null;
  emit(
    format,
    [
      // A batch of reviews only restores nothing: no "Restored 0" line.
      res.restored.length || res.removed.length || !res.unmarked.length
        ? {
            h: 'Restored',
            sub: `${res.restored.length} baselines from ${batch} (${res.source === 'git' ? 'git history' : 'local snapshot'})${res.removed.length ? ` · ${res.removed.length} first baselines moved to trash/` : ''}`,
          }
        : {},
      res.unmarked.length
        ? {
            h: 'Reviews taken back',
            sub: `${res.unmarked.length} from ${batch} · no baseline written`,
          }
        : {},
      res.unchanged.length
        ? {
            note: `Unchanged, nothing written or logged (already the approved bytes): ${res.unchanged.join(', ')}`,
          }
        : {},
      res.refused.length
        ? { h: 'Refused' }
        : checked
          ? { note: checked }
          : bySuite.size
            ? {}
            : { note: 'Nothing to re-check.' },
      ...[...bySuite].map(([s, ids]) => ({
        note: `Undone in suite ${s}: re-check with \`${recheck(s, ids)}\``,
      })),
      res.refused.length ? { list: res.refused.map((x) => `${x.id} — ${x.why}`) } : {},
    ],
    bySuite.size
      ? {
          ...res,
          suiteRecheck: [...bySuite].map(([suite, ids]) => ({
            suite,
            ids,
            command: recheck(suite, ids),
          })),
        }
      : res
  );
  if (res.refused.length) process.exit(1);
  return;
}
