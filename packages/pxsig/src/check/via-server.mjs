/**
 * check/via-server.mjs — when the pxsig server holds the store, the check runs in its queue: post
 * the selection, wait for the queue to drain, report the rows the server wrote and exit with the
 * check's code. `--since` / `--changed` go with it, so the server compares the React Compiler's
 * view of those files with the merge base, as the check here would (check.json's `react`). Also
 * `gitHead`, the commit a run checked.
 */
import { spawnSync } from '../lib/spawn.mjs';
import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { relPath } from '../lib/paths.mjs';
import { readToken, TOKEN_HEADER } from '../lib/guard.mjs';
import { HANDOFF_ENV } from '../lib/lock.mjs';
import { reactConfig } from '../lib/react/config.mjs';
import { failedLine, failedText, failingRows } from '../lib/rows.mjs';
import { runtimeLines, runtimeText } from '../lib/runtime.mjs';
import { envConfig, strictFromEnv } from '../lib/env.mjs';
import { readText } from '../lib/text/config.mjs';
import { reactLines, reactSarif } from './react.mjs';
import {
  appendReadiness,
  checkCounts,
  checkFindings,
  lastLine,
  outcome,
  readinessTally,
} from '../lib/enforcement.mjs';
/** @import { CheckSetup, Die } from './setup.mjs' */
/** @import { Project } from '../types.js' */
/** @import { CheckReport, QueuedCheck, ServerStatus } from '../types/t4.js' */
/** @import { CheckReact, ReactRun } from '../types/react.js' */

/**
 * What the check compares with, for the server: `{ since }` or `{ changed }` (workspace-relative),
 * and `react: false` when React is off here (`--no-react`, PXSIG_REACT=off); empty without either flag.
 * @param {CheckSetup} S
 * @returns {{ since?: string, changed?: string[], react?: false }}
 */
export function comparedWith(S) {
  const { P, flags, str } = S;
  const since = str('since');
  const changed = str('changed');
  if (!since && !changed) return {};
  const off = reactConfig(P, { flags }).off ? { react: /** @type {const} */ (false) } : {};
  if (!changed) return { since: /** @type {string} */ (since), ...off };
  const files = changed
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean)
    .map((f) => (isAbsolute(f) ? relPath(P.workspaceRoot, f) : f));
  return { changed: files, ...off };
}

/**
 * The check's `POST /__pxsig/check`: what to check, what it compares with, and the runtime gate
 * this run resolved (`runtimeGate`), which the server records in check.json for it. A gate a
 * person's `--warn` set goes with the CLI's token, so the server records it although it is weaker
 * than the server's own (serve/report-rows.mjs `recordedGate`).
 * @param {CheckSetup} S
 * @param {string} url the server's
 * @param {string[]} ids
 * @param {string[]} stories
 * @param {(root: string, url: string) => string | null} [token] lib/guard.mjs `readToken`
 * @returns {RequestInit}
 */
export function checkRequest(S, url, ids, stories, token = readToken) {
  const { P, enf } = S;
  // `enf` is null only under --update, which never hands the run to a server.
  const { gates, layers } = /** @type {NonNullable<typeof enf>} */ (enf);
  const t = layers.runtime === '--warn' ? token(P.workspaceRoot, url) : null;
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(t ? { [TOKEN_HEADER]: t } : {}) },
    body: JSON.stringify({
      project: P.name,
      ...(S.suite ? { suite: S.suite } : {}),
      ids,
      stories,
      via: 'check',
      ...comparedWith(S),
      runtimeGate: gates.runtime,
    }),
  };
}

/**
 * The flags the server's check does not take: the run there renders, retries, checks a11y and
 * writes check.json and summary.md its own way, with the configuration it started with, so each
 * of these would be dropped without a word. From `storybook-url` on, the configuration every command
 * takes as flags (lib/workspace/layers.mjs `flagLayer`), `--no-react` aside: it is a note
 * (besideServer), since the server turns off only the compiler analysis of a comparison for it
 * (`comparedWith`'s `react: false`).
 */
const NOT_BESIDE = [
  'out',
  'sarif',
  'no-a11y',
  'retries',
  'concurrency',
  'link-base',
  'storybook-url',
  'storybook-static',
  'storybook-config',
  'grid',
  'min-cell-px',
  'settle-ms',
  'browser',
  'no-text',
];
/**
 * The environment variables that set render configuration (lib/workspace/project.mjs `envLayer`),
 * PXSIG_PLAYWRIGHT (the Playwright package loaded first, lib/workspace/peers.mjs), and
 * PXSIG_TEXT when it turns text capture off (lib/text/config.mjs `readText`). React off
 * (`--no-react`, PXSIG_REACT=off) has a note of its own (besideServer).
 */
const ENV_CONFIG = ['PXSIG_STORYBOOK_URL', 'PXSIG_GRID', 'PXSIG_BROWSER_WS', 'PXSIG_PLAYWRIGHT'];
/** @param {NodeJS.ProcessEnv} env */
const envSet = (env) => [
  ...ENV_CONFIG.filter((k) => env[k]),
  ...(readText(undefined, env).off === 'PXSIG_TEXT=off' ? ['PXSIG_TEXT'] : []),
];
/**
 * The gate variables the engine reads from its own environment (crates/pxsig-cli/src/gate.rs
 * `env_spec`): the server's engine never sees this process's. Each counts when the engine would
 * take it: `v.trim().parse::<f64>()` (RUST_FLOAT: digits with an optional point and exponent, or
 * inf, infinity, nan, any case, signed; never hex), and `parse::<usize>()` for PXSIG_MIN_CELLS
 * (`+` and digits, up to the 64-bit maximum). RUST_WS is what Rust's `str::trim` removes (Unicode
 * White_Space, which leaves U+FEFF).
 */
const GATE_ENV = [
  'PXSIG_THRESHOLD',
  'PXSIG_MIN_SSIM',
  'PXSIG_MAX_CHANGED_PCT',
  'PXSIG_MAX_EDGE_PCT',
  'PXSIG_MIN_CELLS',
];
const RUST_WS =
  '[\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
const RUST_TRIM = new RegExp(`^${RUST_WS}+|${RUST_WS}+$`, 'g');
const RUST_FLOAT = /^[+-]?((\d+\.?\d*|\.\d+)([eE][+-]?\d+)?|inf|infinity|nan)$/i;
const U64_MAX = 18446744073709551615n;
/**
 * Whether the engine takes this gate variable's value.
 * @param {string} k
 * @param {string | undefined} raw
 */
export const gateValue = (k, raw) => {
  const v = String(raw ?? '').replace(RUST_TRIM, '');
  if (k !== 'PXSIG_MIN_CELLS') return RUST_FLOAT.test(v);
  return /^\+?\d+$/.test(v) && BigInt(v.replace('+', '')) <= U64_MAX;
};
/** @param {NodeJS.ProcessEnv} env */
const gateSet = (env) => GATE_ENV.filter((k) => gateValue(k, env[k]));

/**
 * Whether this check can be handed to the server that holds the store (a suite's too: the server
 * checks it into the suite's report). `refused`: the words before
 * "cannot run beside it", and `fix` what to do instead, for `--update`, `--no-server`,
 * a flag the server's check does not take (NOT_BESIDE), or strict env (`--strict-env`,
 * `env.strict`, `PXSIG_STRICT_ENV`): its refusal compares the selected baselines with the
 * environment of this process's browser before rendering, and the server renders with its own
 * browser (its `--browser` / PXSIG_BROWSER_WS and Playwright), whose environment this process
 * cannot see. With the env gate on warn, strict env is a note instead, as the warning it would be
 * here. The gate variables (GATE_ENV) refuse too: they change pass and fail, and the server's
 * engine gates with its own environment. `notes`: what is handed over but not applied, said rather
 * than dropped (ENV_CONFIG set in this process's environment; React off from `--no-react` or
 * PXSIG_REACT=off: the server's render counting follows its own configuration, and it turns off
 * only the compiler analysis of a `--since` / `--changed` comparison). Under the hand-off marker,
 * strict env from the config or the environment and the gate variables are notes too.
 * @param {Pick<CheckSetup, 'flags' | 'P' | 'enf'>} S
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ refused: string | null, fix: string, notes: string[] }}
 */
export function besideServer({ flags, P, enf }, env = process.env) {
  /** @type {string[]} */
  const notes = [];
  /** @param {string} refused @param {string} fix */
  const no = (refused, fix) => ({ refused, fix, notes });
  // Each of these is refused on its own, with its own fix: dropping a flag would not help.
  if (flags.update) return no('--update', 'Approve in the dashboard');
  if (flags['no-server']) return no('this check', 'Approve in the dashboard');
  /** Each refused thing: what, what to do when it is the only one, and what to do among others. */
  /** @type {[string, string, string][]} */
  const refused = [];
  // The quick check or a repair's re-check started this process (lib/lock.mjs HANDOFF_ENV): the
  // `--retries` it passed is dropped, and strict env from the config or the environment and the
  // gate variables are notes. Nothing else is let through.
  const handoff = env[HANDOFF_ENV] === '1';
  const given = NOT_BESIDE.filter(
    (f) => flags[f] !== undefined && !(handoff && f === 'retries')
  ).map((f) => `--${f}`);
  if (given.length)
    refused.push([
      given.join(', '),
      given.length > 1 ? 'Run without them' : 'Run without it',
      `Run without ${given.join(', ')}`,
    ]);
  const gates = gateSet(env);
  if (gates.length && !handoff)
    refused.push([gates.join(', '), `Unset ${gates.join(', ')}`, `Unset ${gates.join(', ')}`]);
  /** @type {[string, string, string] | null} */
  const strict =
    flags['strict-env'] === true
      ? ['--strict-env', 'Run without it', 'Run without --strict-env']
      : envConfig(P.config).strict
        ? ['strict env (`env.strict`)', 'Unset env.strict', 'Unset env.strict']
        : strictFromEnv(env)
          ? ['strict env (`PXSIG_STRICT_ENV`)', 'Unset PXSIG_STRICT_ENV', 'Unset PXSIG_STRICT_ENV']
          : null;
  const noted = handoff && flags['strict-env'] !== true;
  if (strict && enf?.gates.env !== 'warn' && !noted) refused.push(strict);
  else if (strict)
    notes.push(
      `env${enf?.gates.env === 'warn' ? ' (warn mode)' : ''}: ${strict[0]} is not applied beside the server: the baselines' environments are not compared before rendering`
    );
  // Every refusal at once, so one run says all there is to fix.
  if (refused.length === 1) return { refused: refused[0][0], fix: refused[0][1], notes };
  if (refused.length) {
    const fixes = [...new Set(refused.map((r) => r[2]))].map((f, n) =>
      n ? f[0].toLowerCase() + f.slice(1) : f
    );
    return { refused: refused.map((r) => r[0]).join(', '), fix: fixes.join('; '), notes };
  }
  if (gates.length)
    notes.push(
      `not applied beside the server: ${gates.join(', ')} (the server's engine gates with the environment it started with)`
    );
  const reactOff = reactConfig(P, { flags, env }).off;
  const compared = flags.since !== undefined || flags.changed !== undefined;
  if (reactOff === '--no-react' || reactOff === 'PXSIG_REACT=off')
    notes.push(
      `not applied beside the server: React off (${reactOff}): render counting follows the server's configuration${compared ? "; only this comparison's compiler analysis is turned off" : ''}`
    );
  const set = envSet(env);
  if (set.length)
    notes.push(
      `not applied beside the server: ${set.join(', ')} (the server renders with the configuration it started with)`
    );
  return { refused: null, fix: '', notes };
}

/**
 * check.json's `react` as the run that wrote it: what reactLines and reactSarif read.
 * @param {CheckReact | undefined} block
 * @returns {ReactRun | null}
 */
const runOf = (block) =>
  !block
    ? null
    : 'skipped' in block
      ? {
          ran: false,
          why: block.skipped,
          text: 'react: analysis failed (in the server): nothing compared',
        }
      : /** @type {ReactRun} */ (/** @type {unknown} */ ({ ran: true, report: block }));

/**
 * The commit this run checked (for `ci status --from-report`), or null outside git.
 * @param {Project} P
 */
export function gitHead(P) {
  const r = spawnSync('git', ['-C', P.workspaceRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

/**
 * The server holds this store: queue the selection there, wait for its queue to drain, and report
 * the rows it wrote. Exits with the check's code. `notes` (besideServer's, printed before the
 * hand-off) are printed again after the result lines, so a caller that keeps only the log's last
 * lines (`pxsig_check`'s `log`) still has them.
 * @param {CheckSetup} S
 * @param {string} url
 * @param {string[]} ids
 * @param {string[]} [stories]
 * @param {string[]} [notes]
 */
export async function viaServer(S, url, ids, stories = [], notes = []) {
  const { P, flags, enf } = S;
  /** @type {Die} */
  const die = S.die;
  console.log(
    `[check] the pxsig server at ${url} holds this store: queueing ${ids.length} entries there${stories.length ? ` (and registering ${stories.length} new)` : ''}`
  );
  // A Response, or (the server did not answer) this stand-in without a status.
  const post = /** @type {Response | { ok: false, status?: undefined, statusText: string }} */ (
    await fetch(`${url}/__pxsig/check`, checkRequest(S, url, ids, stories)).catch(
      // fetch rejects with an Error (a TypeError) when the server does not answer.
      (/** @type {Error} */ e) => ({ ok: false, statusText: e.message })
    )
  );
  if (!post.ok)
    die(
      `the server holding the store did not take the check (${post.status ?? ''} ${post.statusText ?? ''}); stop it or try again`
    );
  // The server's answer to POST /__pxsig/check (docs/server.md).
  const answer = /** @type {QueuedCheck} */ (await post.json().catch(() => ({})));
  for (const x of answer.skipped ?? []) console.log(`[check] not checked: ${x.name}: ${x.why}`);
  if (answer.registered?.length)
    console.log(
      `[check] the server registered ${answer.registered.length} NEW entries (no signature: a person approves their first render)`
    );
  if (Array.isArray(answer.queued)) ids = answer.queued;
  if (!ids.length) die('no entries selected');
  const t0 = Date.now();
  for (;;) {
    await new Promise((r) => setTimeout(r, 1000));
    // GET /__pxsig/status (docs/server.md), or null when the server does not answer.
    const s = /** @type {ServerStatus | null} */ (
      await fetch(`${url}/__pxsig/status`, { signal: AbortSignal.timeout(5000) })
        .then((r) => r.json())
        .catch(() => null)
    );
    if (!s) die('the server went away during the check');
    if (!s.running && !s.queued) break;
    if (Date.now() - t0 > (Number(flags['timeout-s']) || 1800) * 1000)
      die('timed out waiting for the server queue');
  }
  // check.json (a suite's check-<suite>.json), as the server wrote it.
  const report = /** @type {CheckReport} */ (
    JSON.parse(readFileSync(P.store.check(S.suite), 'utf8'))
  );
  const want = new Set(ids);
  const rows = report.rows.filter((r) => want.has(r.id));
  const failed = failingRows(rows);
  console.log(
    `[check] ${rows.length} checked via the server · ${rows.filter((r) => r.pass).length} pass · ${failedText(failed)}${runtimeText(rows)} · ${((Date.now() - t0) / 1000).toFixed(1)} s`
  );
  for (const r of failed.slice(0, 20)) console.log(failedLine(r));
  // `enf` is null only under --update, which never hands the run to a server.
  const runtimeOff = /** @type {NonNullable<typeof enf>} */ (enf).gates.runtime === 'off';
  for (const l of runtimeLines(rows, { off: runtimeOff })) console.log(l);
  // The React lines and `--react-sarif`, as the check here prints and writes them.
  // Only when this run compared: an earlier run's block stays in check.json until the next one.
  const react =
    S.str('since') || S.str('changed')
      ? runOf(/** @type {CheckReact | undefined} */ (report.react))
      : null;
  for (const l of reactLines(react, rows, P)) console.log(l);
  const sarif = S.str('react-sarif');
  if (sarif) console.log(reactSarif(sarif, react, rows, S.manifest.stories));
  // `enf` is null only under --update, which never hands the run to a server.
  const gated = outcome(/** @type {NonNullable<typeof enf>} */ (enf), checkFindings(rows));
  appendReadiness(P, /** @type {NonNullable<typeof enf>} */ (enf), gated, {
    source: 'check',
    counts: checkCounts(rows),
  });
  const last = lastLine(
    /** @type {NonNullable<typeof enf>} */ (enf),
    gated,
    /** @type {NonNullable<typeof enf>} */ (enf).configured.length ? readinessTally(P) : null
  );
  for (const n of notes) console.log(`[check] ${n}`);
  if (last) console.log(`[pxsig] ${last}`);
  process.exit(gated.exit);
}
