/**
 * lib/decisions.mjs — the reason a person gives with a decision stays on the machine.
 *
 * The approval and a11y logs are committed: each line carries the decision's opaque reference
 * (`ref`, lib/approvals/core.mjs `decisionRef`) and no reason. The reason goes to
 * `<store>/reports/decisions.ndjson`, one line per reference, and only when the store's reports/
 * is git-ignored (`reportsIgnored`): a file git could pick up never holds one. No line names a
 * person, a host or a path.
 */
import { existsSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { execFile, spawnSync } from './spawn.mjs';
import { appendLine, readLines } from './files.mjs';
import { stamp } from './approvals/stamp.mjs';
import { shortPath, toPosix } from './paths.mjs';
import { BIDI_CLASS } from './bidi.mjs';

/** What a reason never keeps: control characters, line breaks and bidirectional controls. */
// oxlint-disable-next-line no-control-regex -- control characters are what this removes
const UNSAFE = new RegExp(String.raw`[\u0000-\u001f\u007f-\u009f\u2028\u2029${BIDI_CLASS}]`, 'g');

/** An approve or prune reason's limit, in characters. */
export const REASON_MAX = 500;

/**
 * A reason as stored: one line of plain text. Control characters, line breaks and Unicode's
 * bidirectional controls (lib/bidi.mjs) become a space, runs of spaces one, the ends are trimmed
 * and the rest is cut at `max` characters (as a reader counts them). Nothing left (or not a
 * string): no reason, null.
 * @param {unknown} v
 * @param {number} [max]
 * @returns {string | null}
 */
export function reasonText(v, max = REASON_MAX) {
  if (typeof v !== 'string') return null;
  const one = v.replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim();
  // Characters as a reader sees them (grapheme clusters): an emoji is never cut in half.
  const chars = Array.from(new Intl.Segmenter().segment(one), (g) => g.segment);
  return chars.slice(0, max).join('').trim() || null;
}

/** @typedef {{ workspaceRoot: string, store: { root: string, reports: string } }} DecisionProject */

/** @param {DecisionProject} P */
export const decisionsFile = (P) => join(P.store.reports, 'decisions.ndjson');

/**
 * Where git is asked from (the first folder that exists), and the file's path from there.
 * @param {DecisionProject} P
 */
function where(P) {
  const dir =
    [P.store.reports, P.store.root, P.workspaceRoot].find((d) => existsSync(d)) ?? P.workspaceRoot;
  return { dir, args: ['-C', dir, 'check-ignore', '-q', toPosix(relative(dir, decisionsFile(P)))] };
}
/**
 * git's environment for `check-ignore`: this one, in the C locale, so its errors are in English
 * (ignoreState reads "not a git repository" and "dubious ownership" from them).
 * @returns {NodeJS.ProcessEnv}
 */
const gitEnv = () => ({ ...process.env, LC_ALL: 'C', LANGUAGE: 'C' });

/**
 * Whether `dir` or a folder above it looks like a repository: a `.git` folder with a `HEAD`, or a
 * `.git` file (a worktree's or a submodule's pointer). An empty `.git` folder is none to git either.
 * @param {string} dir
 */
function inGitTree(dir) {
  for (let d = resolve(dir); ; d = dirname(d)) {
    const g = join(d, '.git');
    if (existsSync(join(g, 'HEAD')) || (existsSync(g) && !statSync(g).isDirectory())) return true;
    if (dirname(d) === d) return false;
  }
}

/**
 * What `git check-ignore` said, as reports/ is kept: 0 ignored; outside any repository (git says
 * "not a git repository" and no `.git` is above the store) nothing can be committed, so ignored;
 * 1 not ignored (a tracked file too). Any other answer (a git error such as "dubious ownership" or
 * a broken index, or no git) fails closed: not ignored, with `why`, so no reason is written where
 * git might commit it.
 * @param {string} dir
 * @param {number | null | undefined} status
 * @param {string} stderr
 * @param {boolean} [missing] git did not start
 * @returns {IgnoreState}
 */
export function ignoreState(dir, status, stderr, missing = false) {
  if (status === 0) return { ignored: true, why: null };
  if (status === 1) return { ignored: false, why: null };
  const first =
    String(stderr ?? '')
      .trim()
      .split('\n')[0] ?? '';
  if (!missing && /not a git repository/i.test(first) && !inGitTree(dir))
    return { ignored: true, why: null };
  // git's own words can hold the repository's absolute path: named by kind, never quoted.
  const why = missing
    ? 'git did not start'
    : /dubious ownership/i.test(first)
      ? 'git does not trust the repository: dubious ownership, see git config safe.directory'
      : `git check-ignore exited ${status ?? 'without a status'}`;
  return { ignored: false, why };
}
/** @typedef {{ ignored: boolean, why: string | null }} IgnoreState */
/** @type {Map<string, { at: number, state: IgnoreState }>} */
const cache = new Map();
const CACHE_MS = 10_000;
/** @param {string} dir */
const cached = (dir) => {
  const c = cache.get(dir);
  return c && Date.now() - c.at < CACHE_MS ? c.state : null;
};
/**
 * @param {string} dir
 * @param {IgnoreState} state
 */
const remember = (dir, state) => (cache.set(dir, { at: Date.now(), state }), state);
/** Forget what git said (a test, or a .gitignore just written): the next call asks again. */
export const forgetIgnored = () => cache.clear();

/**
 * Whether git leaves the store's reports/ out (decisions.ndjson as the probe), and why not when
 * git could not say (`why`); cached 10 s per store.
 * @param {DecisionProject} P
 * @returns {IgnoreState}
 */
export function reportsState(P) {
  const { dir, args } = where(P);
  const c = cached(dir);
  if (c != null) return c;
  try {
    const r = spawnSync('git', args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      encoding: 'utf8',
      env: gitEnv(),
    });
    // A spawn error (`r.error`: ENOENT, EACCES, …) is "git did not start"; a git killed by a
    // signal has no status.
    return remember(dir, ignoreState(dir, r.status, String(r.stderr ?? ''), !!r.error));
  } catch {
    // git refused to start: fail closed
    return remember(dir, ignoreState(dir, null, '', true));
  }
}

/**
 * Whether git leaves the store's reports/ out: `reportsState(P).ignored`.
 * @param {DecisionProject} P
 * @returns {boolean}
 */
export const reportsIgnored = (P) => reportsState(P).ignored;

/**
 * `reportsState` without blocking the event loop (the server).
 * @param {DecisionProject} P
 * @returns {Promise<IgnoreState>}
 */
export function reportsStateAsync(P) {
  const { dir, args } = where(P);
  const c = cached(dir);
  if (c != null) return Promise.resolve(c);
  return new Promise((ok) => {
    try {
      execFile('git', args, { encoding: 'utf8', env: gitEnv() }, (err, _out, stderr) => {
        const code = /** @type {{ code?: unknown } | null} */ (err)?.code;
        const status = !err ? 0 : typeof code === 'number' ? code : null;
        // A spawn error (an errno code: ENOENT, EACCES, E2BIG, …) is "git did not start", as any
        // `r.error` is in the sync path; a git killed by a signal has no status.
        const spawnError = typeof code === 'string' && /^E[A-Z0-9]+$/.test(code);
        ok(remember(dir, ignoreState(dir, status, String(stderr ?? ''), spawnError)));
      });
    } catch {
      ok(remember(dir, ignoreState(dir, null, '', true)));
    }
  });
}

/**
 * `reportsIgnored` without blocking the event loop (the server).
 * @param {DecisionProject} P
 * @returns {Promise<boolean>}
 */
export const reportsIgnoredAsync = async (P) => (await reportsStateAsync(P)).ignored;

/**
 * Keep a decision's reason beside its reference, when there is one and reports/ is git-ignored.
 * @param {DecisionProject} P
 * @param {{ ref: string, log: 'approvals' | 'a11y', id: string, batch?: string | null, via: string, reason?: unknown }} d
 * @param {boolean} ignored `reportsIgnored(P)`, asked by the caller only when there is a reason
 * @returns {{ kept: boolean }}
 */
export function keepReason(P, { ref, log, id, batch = null, via, reason }, ignored) {
  const text = reasonText(reason);
  if (!text || !ignored) return { kept: false };
  const at = new Date().toISOString();
  appendLine(decisionsFile(P), stamp({ at, ref, log, id, batch, via, reason: text }));
  return { kept: true };
}

/**
 * The kept reasons, by reference. A missing or unreadable file reads as none; a torn line (or any
 * line that is not a reason) is left out. Never throws.
 * @param {DecisionProject} P
 * @returns {Map<string, string>}
 */
export function readReasons(P) {
  /** @type {Map<string, string>} */
  const out = new Map();
  let lines = [];
  try {
    lines = readLines(decisionsFile(P)).lines;
  } catch {
    return out;
  }
  for (const l of lines) {
    const { ref, reason } = /** @type {{ ref?: unknown, reason?: unknown }} */ (l ?? {});
    if (typeof ref === 'string' && typeof reason === 'string') out.set(ref, reason);
  }
  return out;
}

/**
 * What the CLI prints, once, when a reason was given and not kept; `what` names it (`Note` for a
 * rejection's reason, which the server says so in its answer).
 * @param {DecisionProject} P
 * @param {'Reason' | 'Note'} [what]
 * @param {IgnoreState | null} [state] what `reportsState(P)` answered the caller
 */
export function notKept(P, what = 'Reason', state = null) {
  // The folder's name when the store is outside the workspace: never a ../ or absolute path.
  const reports = `${shortPath(P.workspaceRoot, P.store.reports)}/`;
  // What git said: the caller's answer, else the last one for this store (cached 10 s). An error is
  // named, never taken for "not ignored".
  const why = (state ?? cached(where(P).dir))?.why;
  return why
    ? `${what} not kept: git could not say whether ${reports} is git-ignored (${why}). pxsig doctor shows the fix.`
    : `${what} not kept: ${reports} is not git-ignored. pxsig doctor shows the fix.`;
}
