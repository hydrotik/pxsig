/**
 * integrity/unreviewed.mjs — baselines no person approved, told from the approval log, never guessed
 * (docs/integrity.md, "Unreviewed baselines").
 *
 * Reviewed: a line of approvals.ndjson for the entry, made by a person, logged exactly the bytes
 * the baseline holds now (its `after` is the file's sha256). A person's line came through the
 * dashboard or the CLI (`PERSON_VIA`), carries no assistant marker (`agent`) and is not an undo.
 * Anything else is unreviewed: written by `pxsig migrate`, `approve verify --adopt`,
 * `check --update` or an assistant; logged by no line at all; or bytes no line logged (changed
 * outside pxsig). An undo back to bytes a person approved is reviewed again. A re-take for a new
 * render environment that passed the gate against the baseline it replaced (`kind: environment`,
 * `passed: true`, since 0.7.8) keeps that baseline's review: the image was looked at before. A
 * person's "Mark reviewed" (`kind: review`, 0.7.8) logs the bytes a baseline already holds and writes
 * none: it reviews them until its batch is undone, and what wrote the bytes is read past it.
 *
 * The ratchet needs no file of its own. An unreviewed baseline whose bytes were written before
 * RATCHET_VERSION (its line's `pxsig` older, or no line for the entry at all) is in the **queue**,
 * which only shrinks: no newer pxsig can add to it. One written by RATCHET_VERSION or later, or
 * bytes no line logged for an entry that has lines, is **new**: growth past the ratchet, named
 * in a setup problem (`unreviewed-new`, warn). Nothing fails. A flag, not a status: an entry keeps
 * its status and issues, and carries `unreviewed` beside them.
 *
 * The queue's order (badge RCA, owner decision 4): the components an adapter uses first, then the
 * most used, then the rest. Only the project knows those, so `approvals.reviewOrder` may name a
 * workspace-relative JSON file `{ "first": [component, …], "usage": { component: count } }`. A
 * component matches by its ledger name or that name's last segment (`components/Badge` → Badge).
 * Without the file, by name.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PERSON_VIA } from '../approvals/stamp.mjs';
import { hashOf } from './sig-read.mjs';
import { readLines } from '../files.mjs';
import { componentOf } from './stories.mjs';
import { manifestOf } from './context.mjs';
/** @import { ApprovalLine } from '../../types.js' */
/** @import { Ledger, LedgerEntry, LedgerSetup } from '../../types/t3.js' */
/** @import { IntegrityContext } from './context.mjs' */

/** The release the ratchet starts at: unreviewed bytes written from it on are growth. */
export const RATCHET_VERSION = '0.7.7';
/** How many of the queue the summary names. */
export const QUEUE_SHOWN = 10;

/** @param {string | undefined} v @returns {number[]} */
const parts = (v) =>
  String(v ?? '0')
    .split('-')[0]
    .split('.')
    .map((n) => Number(n) || 0);
/**
 * Whether version `v` is `min` or later (a pre-release of `min` counts as `min`).
 * @param {string | undefined} v
 * @param {string} min
 */
export function atLeast(v, min) {
  const a = parts(v);
  const b = parts(min);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
}

/**
 * Whether a log line is a person's decision. A record repair (`kind: record-repair`,
 * lib/approvals/record-repair.mjs) is a person's line but approves no change: never a review.
 * @param {ApprovalLine} l
 */
export const byPerson = (l) =>
  PERSON_VIA.has(l.via) && !l.agent && !l.undo && l.kind !== 'record-repair';

/**
 * Whether a log line re-took a baseline for a new environment after it passed the gate against the
 * one it replaced (`check --update --kind environment`, pxsig's own screens). A `kind` alone proves
 * nothing: before 0.7.8 `check --update` wrote every render under any kind.
 * @param {ApprovalLine} l
 */
export const passedRetake = (l) =>
  l.kind === 'environment' && l.passed === true && !l.agent && !l.undo && !!l.before;

/**
 * Lines of a review ("Mark reviewed", `kind: review`) and of its undo, from the dashboard or
 * `pxsig approve undo`: they log bytes another line wrote, and write none.
 * @param {ApprovalLine[]} lines
 * @returns {(l: ApprovalLine) => boolean}
 */
export function reviewLines(lines) {
  const batches = new Set(lines.filter((l) => l.kind === 'review' && !l.undo).map((l) => l.batch));
  return (l) => l.kind === 'review' || batches.has(String(l.batch).replace(/(-undo)+$/, ''));
}

/**
 * Whether the bytes `hash` are reviewed: a person's line logged them (a review whose batch was
 * undone does not count), or a passed re-take wrote them over reviewed bytes.
 * @param {ApprovalLine[]} lines
 * @param {string} hash
 * @param {Set<string>} [seen] the hashes already followed (a log that loops ends here)
 * @returns {boolean}
 */
function reviewed(lines, hash, seen = new Set()) {
  if (seen.has(hash)) return false;
  seen.add(hash);
  const undone = new Set(
    lines.filter((l) => l.undo).map((l) => String(l.batch).replace(/-undo$/, ''))
  );
  return lines.some(
    (l) =>
      l.after === hash &&
      ((byPerson(l) && !(l.kind === 'review' && undone.has(l.batch))) ||
        (passedRetake(l) && reviewed(lines, /** @type {string} */ (l.before), seen)))
  );
}

/**
 * The line whose state the bytes `hash` carry: the last line that logged them, and for a record
 * repair the line that logged the bytes it replaced (a repair keeps the entry's state). The undo
 * of a record repair puts back the bytes an earlier line logged, so that line's state comes back
 * too; the undo of any other batch is the line that wrote the bytes.
 * @param {ApprovalLine[]} lines
 * @param {string} hash
 * @returns {ApprovalLine | undefined}
 */
function wroteBy(lines, hash) {
  const repairs = new Set(lines.filter((l) => l.kind === 'record-repair').map((l) => l.batch));
  /** @param {ApprovalLine} l */
  const undoesRepair = (l) => !!l.undo && repairs.has(String(l.batch).replace(/-undo$/, ''));
  const logged = lines.filter((l) => l.after === hash);
  let wrote = logged.filter((l) => !undoesRepair(l)).pop() ?? logged.pop();
  /** @type {Set<ApprovalLine>} */
  const seen = new Set();
  while (wrote?.kind === 'record-repair' && wrote.before && !seen.has(wrote)) {
    seen.add(wrote);
    const before = wrote.before;
    const prior = lines.filter((l) => l.after === before).pop();
    if (!prior) break;
    wrote = prior;
  }
  return wrote;
}

/**
 * An entry's review state from its log lines and its baseline's current hash.
 * @param {ApprovalLine[]} lines the entry's lines, oldest first
 * @param {string} hash
 * @returns {{ reviewed: true } | { reviewed: false, new: boolean, by: string }}
 *   `by`: what wrote the bytes (the line's `via`, `assistant`, `unlogged` or `outside pxsig`)
 */
export function reviewState(lines, hash) {
  if (reviewed(lines, hash)) return { reviewed: true };
  const review = reviewLines(lines);
  const own = lines.filter((l) => !review(l));
  const wrote = wroteBy(own, hash);
  if (wrote)
    return {
      reviewed: false,
      new: atLeast(wrote.pxsig, RATCHET_VERSION),
      by: wrote.agent ? 'assistant' : wrote.via,
    };
  return own.length
    ? { reviewed: false, new: true, by: 'outside pxsig' }
    : { reviewed: false, new: false, by: 'unlogged' };
}

/**
 * The queue's order: `approvals.reviewOrder`'s file, when the project names one.
 * @param {IntegrityContext} ctx
 * @returns {{ rank: (component: string) => [number, number], source: 'file' | 'name', problem?: string }}
 */
export function reviewOrder(ctx) {
  const rel = ctx.config.approvals?.reviewOrder;
  const byName = {
    rank: () => /** @type {[number, number]} */ ([0, 0]),
    source: /** @type {const} */ ('name'),
  };
  if (!rel) return byName;
  const file = resolve(ctx.repoRoot, rel);
  /** @type {unknown} */
  let read = null;
  try {
    // A JSON file the project wrote: its two keys are checked below.
    if (existsSync(file)) read = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    read = null;
  }
  if (!read || typeof read !== 'object')
    return { ...byName, problem: `approvals.reviewOrder: ${rel} is missing or not JSON` };
  const data = /** @type {{ first?: unknown, usage?: unknown }} */ (read);
  const first = Array.isArray(data.first) ? data.first.map(String) : [];
  const usage = /** @type {Record<string, number>} */ (
    data.usage && typeof data.usage === 'object' ? data.usage : {}
  );
  /** @param {string} c */
  const keys = (c) => [c, c.split('/').pop() ?? c];
  return {
    source: 'file',
    rank: (c) => {
      const k = keys(c);
      const i = first.findIndex((f) => k.includes(f));
      const used = Math.max(0, ...k.map((x) => Number(usage[x]) || 0));
      return [i >= 0 ? i : first.length, -used];
    },
  };
}

/**
 * The ledger with every unreviewed baseline flagged: `unreviewed` on its entry (`queue`: its place,
 * or `new: true`) and the count on its component, `summary.unreviewed`, and the `unreviewed-new`
 * setup problem when the queue grew. Writes nothing.
 * @param {Ledger} ledger
 * @param {IntegrityContext} ctx
 * @returns {Ledger}
 */
export function withReview(ledger, ctx) {
  const { lines } = /** @type {{ lines: ApprovalLine[] }} */ (readLines(ctx.files.approvals));
  /** @type {Map<string, ApprovalLine[]>} */
  const byId = new Map();
  for (const l of lines) byId.set(l.id, [...(byId.get(l.id) ?? []), l]);
  /** @type {{ entry: LedgerEntry, state: { new: boolean, by: string }, hash: string }[]} */
  const flagged = [];
  for (const e of ledger.entries) {
    if (!e.files?.sigExists || e.status === 'excluded') continue;
    const hash = hashOf(resolve(ctx.repoRoot, e.files.sig));
    if (!hash) continue;
    const state = reviewState(byId.get(e.id) ?? [], hash);
    if (!state.reviewed) flagged.push({ entry: e, state, hash });
  }
  const order = reviewOrder(ctx);
  const queue = flagged
    .filter((f) => !f.state.new)
    .map((f) => f.entry)
    .sort((a, b) => {
      const [ra, ua] = order.rank(a.component);
      const [rb, ub] = order.rank(b.component);
      return (
        ra - rb || ua - ub || a.component.localeCompare(b.component) || a.id.localeCompare(b.id)
      );
    });
  const place = new Map(queue.map((e, i) => [e.id, i + 1]));
  const grown = flagged.filter((f) => f.state.new);
  for (const { entry, state, hash } of flagged) {
    const at = place.get(entry.id);
    // The bytes assessed: "Mark reviewed" sends them back, and the server refuses other ones.
    const by = { by: state.by, sha256: hash };
    entry.unreviewed = at != null ? { queue: at, ...by } : { new: true, ...by };
  }
  /** @type {Map<string, number>} */
  const perComponent = new Map();
  for (const { entry } of flagged)
    perComponent.set(entry.component, (perComponent.get(entry.component) ?? 0) + 1);
  const components = ledger.components.map((c) =>
    perComponent.has(c.component) ? { ...c, unreviewed: perComponent.get(c.component) } : c
  );
  /** @type {LedgerSetup[]} */
  const setup = [];
  if (grown.length)
    setup.push({
      code: 'unreviewed-new',
      severity: ctx.integrity.severity['unreviewed-new'] ?? 'warn',
      count: grown.length,
      reason: `${grown.length} baseline${grown.length === 1 ? '' : 's'} no person approved, written since the review queue was closed (${grown
        .slice(0, 3)
        .map((f) => `${f.entry.id}, by ${f.state.by}`)
        .join(
          '; '
        )}${grown.length > 3 ? '; …' : ''}): approve each in the dashboard after looking at it, or mark it reviewed when it passes`,
    });
  if (order.problem) setup.push({ code: 'review-order', severity: 'warn', reason: order.problem });
  return {
    ...ledger,
    components,
    setup: [...ledger.setup, ...setup],
    summary: {
      ...ledger.summary,
      unreviewed: {
        count: flagged.length,
        queue: queue.length,
        new: grown.length,
        order: order.source,
        next: queue.slice(0, QUEUE_SHOWN).map((e) => e.id),
      },
    },
  };
}

/**
 * `summary.unreviewed` without the rest of the ledger: the manifest's entries, each with its
 * baseline, flagged as `withReview` flags them (for `pxsig status` and `pxsig_status`, which do not
 * reconcile). Entries in a `nonVisual` folder are left out, as the ledger leaves them out.
 * @param {IntegrityContext} ctx
 */
export function unreviewedSummary(ctx) {
  const manifest =
    /** @type {{ stories?: { id: string, story?: string, sig: string, importPath?: string }[] } | null} */ (
      manifestOf(ctx)
    );
  const nonVisual = new Set(ctx.config.nonVisual ?? []);
  const entries = /** @type {LedgerEntry[]} */ (
    (manifest?.stories ?? [])
      .map((e) => ({
        id: e.id,
        component: componentOf(ctx, e.importPath, e.story ?? null) ?? '(unscoped)',
        status: 'ok',
        files: { sig: e.sig, sigExists: existsSync(resolve(ctx.repoRoot, e.sig)) },
      }))
      .filter((e) => !nonVisual.has(e.component.split('/')[0]))
  );
  const L = /** @type {Ledger} */ (
    /** @type {unknown} */ ({ entries, components: [], setup: [], summary: {} })
  );
  return withReview(L, ctx).summary.unreviewed ?? null;
}
