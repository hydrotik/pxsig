/**
 * rows.mjs — one check row per manifest entry, shared by check.mjs (full runs)
 * and serve.mjs (on-demand re-checks from the dashboard, the addon and watch
 * mode), so every producer writes the same shape into <store>/reports/check.json.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runtimeCounts } from './runtime.mjs';
/** @import { CheckRow, CheckSummary, EngineResult, ManifestEntry, RenderResult } from '../types.js' */
/** @import { RenderCounts } from '../types/react.js' */

/**
 * The engine's verdict on an entry with no signature yet: nothing to compare with, so a fresh
 * render cannot pass either (check.mjs does not retry it). The engine says so with
 * `code: "no-baseline"`; a row with no `code` (from an older engine: a stale `PXSIG_BIN`, or a
 * check.json it wrote) by its `error`, which starts `no baseline sig`.
 * @param {EngineResult | null | undefined} r
 */
export const noBaseline = (r) =>
  r?.code === undefined
    ? String(r?.error ?? '').startsWith('no baseline sig')
    : r.code === 'no-baseline';

/**
 * Refuse a verdict made without the color rule (docs/spec.md, "The color rule"): since 0.7.7 the
 * engine records `color` on every row it compared (`null` when the rule did not run, and the
 * row's `gate.color` says whether it is on), so a compared row without the key comes from an
 * older engine (a stale PXSIG_BIN, a container image's), which would pass a color change.
 * @param {string} id
 * @param {EngineResult | null | undefined} r
 */
export function assertColorRule(id, r) {
  if (r && /** @type {{ metrics?: unknown }} */ (r).metrics && !('color' in r))
    throw new Error(
      `${id} was checked by an engine without the color rule (older than 0.7.7: a stale PXSIG_BIN, or a container image's): its verdict would pass a color change. Use this pxsig's engine`
    );
}

/**
 * `{ renderSha256 }` of a render's file, or nothing when it cannot be read.
 * @param {string} png
 * @returns {{ renderSha256?: string }}
 */
function sha256Of(png) {
  try {
    return { renderSha256: createHash('sha256').update(readFileSync(png)).digest('hex') };
  } catch {
    return {};
  }
}

/**
 * Merge the Rust verdict, the render (error, timing, axe) and the a11y baseline. Of the entry it
 * reads `id`, and the rest with fallbacks.
 * @param {Pick<ManifestEntry, 'id'> & Partial<ManifestEntry>} e
 * @param {EngineResult | null | undefined} rust
 * @param {RenderResult | null | undefined} render
 * @param {Record<string, string[]> | null | undefined} a11yBase entry id → its accepted rule ids
 * @param {{ defaultMode?: string }} manifest
 * @param {unknown} [js]
 * @returns {CheckRow}
 */
export function buildRow(e, rust, render, a11yBase, manifest, js) {
  // A render that failed carries no comparison (below): there is no verdict to check.
  if (!render?.error) assertColorRule(e.id, rust);
  const r = rust ?? {};
  const rr = render ?? {};
  const violations = rr.a11y?.violations ?? null;
  const known = a11yBase?.[e.id] ?? (a11yBase ? [] : null);
  const a11y = rr.a11y
    ? {
        ...rr.a11y,
        new: violations && known ? violations.filter((v) => !known.includes(v.id)).length : 0,
        baseline: known,
      }
    : null;
  // No signature yet (a story added since the last approval): rendered fine, nothing to compare
  // with. Not an error — a NEW entry waiting for a person to approve its first render.
  const isNew = !rr.error && noBaseline(r);
  return {
    // A render that failed leaves the previous image on disk; its comparison describes a story
    // that did not render this time, so a render error carries no metrics and is not "changed".
    ...(rr.error ? {} : r),
    id: e.id,
    story: e.story ?? e.id,
    mode: e.mode ?? manifest.defaultMode,
    state: e.state ?? null,
    browser: e.browser ?? 'chromium',
    // The mode's Storybook globals, so the dashboard can open the story as it was rendered.
    ...(e.globals ? { globals: e.globals } : {}),
    pass: rr.error ? false : r.pass === true || r.flaky === true,
    // An error (the render's, or the engine's: an identical render across many entries) is not a change.
    changed: !rr.error && (isNew || !r.error) && r.pass !== true && !r.flaky,
    error: rr.error ?? (isNew ? null : (r.error ?? null)),
    ...(isNew
      ? { new: true, reasons: ['new: no baseline yet — approve its first render'], note: 'new' }
      : {}),
    renderMs: Math.round(rr.ms ?? 0),
    // The bytes of the render this verdict is about (latest/<id>.png, after any trim): a decision
    // on an entry another manifest also renders acts only on these (serve/suites.mjs).
    ...(!rr.error && rr.png ? sha256Of(rr.png) : {}),
    // When this verdict was made. Rows carried forward keep theirs, so a report can
    // mix ages: pxsig_stale compares it with source edits.
    checkedAt: new Date().toISOString(),
    a11y,
    // React commits and renders at capture (`react.renders`); absent when not counted.
    ...(rr.renders !== undefined ? { renders: rr.renders } : {}),
    // The React probe's summary of the same render (`perf.probe`); absent when it is off.
    ...(rr.perf !== undefined ? { perf: rr.perf } : {}),
    // What the page said at runtime (lib/capture/runtime.mjs); absent when it said nothing.
    ...(rr.runtime ? { runtime: rr.runtime } : {}),
    ...(js ? { js } : {}),
  };
}

/**
 * @template {Record<string, unknown>} [X={}]
 * @param {CheckRow[]} rows
 * @param {X} [extra] keys the caller adds to the summary; the default `{}` adds none
 * @returns {CheckSummary & X}
 */
export function summarize(rows, extra = /** @type {X} */ ({})) {
  const checked = rows.filter((r) => !r.skipped);
  return {
    entries: rows.length,
    checked: checked.length,
    skipped: rows.length - checked.length,
    passed: checked.filter((r) => r.pass && !r.flaky).length,
    // Not passing and not yet approved: new entries and render errors included (the exit code).
    failed: checked.filter((r) => !r.pass && !r.approved).length,
    // Real changes only: a render that differs from its baseline, waiting for a decision.
    changed: checked.filter((r) => !r.pass && !r.error && !r.new && !r.approved).length,
    /** Approved in review since this verdict (the server marks the row; the next check clears it). */
    approved: checked.filter((r) => r.approved).length,
    flaky: checked.filter((r) => r.flaky).length,
    new: checked.filter((r) => r.new).length,
    errors: checked.filter((r) => r.error).length,
    cached: checked.filter((r) => r.cached).length,
    a11yViolations: checked.reduce((a, r) => a + (r.a11y?.violations?.length ?? 0), 0),
    a11yNew: checked.reduce((a, r) => a + (r.a11y?.new ?? 0), 0),
    modes: [...new Set(checked.map((r) => r.mode))],
    // Entries React was still committing at capture: an alert, never a failure.
    ...(checked.some((r) => r.renders !== undefined)
      ? { renderAlerts: checked.filter((r) => r.renders?.settled === false).length }
      : {}),
    // Entries whose page had a runtime error (the runtime gate), and those with warnings only.
    ...(checked.some((r) => r.runtime)
      ? {
          runtimeErrors: checked.filter((r) => runtimeCounts(r.runtime).errors > 0).length,
          runtimeWarnings: checked.filter((r) => {
            const c = runtimeCounts(r.runtime);
            return !c.errors && c.warnings > 0;
          }).length,
        }
      : {}),
    ...extra,
  };
}

/**
 * Drops the rows whose entry is no longer in the manifest: a story removed (or renamed) on another
 * branch would otherwise linger in check.json as a stale "new" or failing row that nothing can
 * re-check or approve. An empty manifest drops nothing (it means "not loaded", not "no stories").
 * Returns the ids dropped; `check.rows` and `check.summary` are updated in place.
 * @param {{ rows?: CheckRow[], summary?: Record<string, unknown> } | null | undefined} check
 * @param {{ stories?: { id: string }[] } | null | undefined} manifest
 * @returns {string[]}
 */
export function dropStaleRows(check, manifest) {
  const known = new Set((manifest?.stories ?? []).map((e) => e.id));
  if (!known.size || !Array.isArray(check?.rows)) return [];
  const dropped = check.rows.filter((r) => !known.has(r.id)).map((r) => r.id);
  if (dropped.length) {
    check.rows = check.rows.filter((r) => known.has(r.id));
    check.summary = { ...check.summary, ...summarize(check.rows) };
  }
  return dropped;
}

/**
 * A checked row's render counts with when they were measured (`at`) and the mount counts of the
 * row it replaces (`prev`, "since the last check in this store": information, never compared).
 * A row without counts is returned as it is.
 * @template {{ renders?: RenderCounts | null }} R
 * @param {R} row
 * @param {{ renders?: RenderCounts | null } | undefined} old the row it replaces
 * @param {string} at
 * @returns {R}
 */
export function stampRenders(row, old, at) {
  if (!row.renders) return row;
  const was = old?.renders;
  return {
    ...row,
    renders: {
      ...row.renders,
      at,
      ...(was
        ? { prev: { commits: was.mount.commits, rendered: was.mount.rendered, at: was.at ?? null } }
        : {}),
    },
  };
}

/**
 * Whether renders that hit Storybook's error page mean Storybook itself is broken (a setup error:
 * nothing is recorded) rather than a few stories failing (recorded as render errors). Three or
 * more, and at least half the renders: one or two failing stories are their own errors, so a
 * story checked alone that throws is recorded, not dropped as a setup error.
 * @param {number} errors
 * @param {number} total
 */
export const storybookBroken = (errors, total) => errors >= Math.max(3, total / 2);

/**
 * The rows the CLI counts and lists as failing: not passing, and not approved since their verdict
 * (an approval through the server marks the row `approved` and leaves `pass` as it was, until a
 * check re-checks that entry, or the approval is undone).
 * @param {Iterable<CheckRow>} rows
 */
export const failingRows = (rows) => [...rows].filter((r) => !r.pass && !r.approved);

/**
 * How the CLI names a failing row: ERROR, NEW (no baseline yet) or CHANGED. An error is an entry
 * with no verdict to approve: the render failed, the engine could not compare it, or its render was
 * identical to many other failing entries', which points at an error overlay or a blank preview,
 * not a design change (crates/pxsig-cli/src/batch/check.rs flag_identical_renders).
 */
export const failKind = (/** @type {CheckRow} */ r) =>
  r.error ? 'ERROR' : r.new ? 'NEW' : 'CHANGED';

/**
 * The failing rows of a run as the CLI counts them, each in one kind (`failKind`):
 * `3 changed · 1 new · 2 errors`. `changed` always shows; `new` and `errors` only
 * when there are any.
 * @param {CheckRow[]} failing rows that did not pass
 */
export function failedText(failing) {
  const n = { CHANGED: 0, NEW: 0, ERROR: 0 };
  for (const r of failing) n[failKind(r)]++;
  return [
    `${n.CHANGED} changed`,
    ...(n.NEW ? [`${n.NEW} new`] : []),
    ...(n.ERROR ? [`${n.ERROR} error${n.ERROR === 1 ? '' : 's'}`] : []),
  ].join(' · ');
}

/** The line the CLI lists a failing row with: its kind, its id and why. */
export const failedLine = (/** @type {CheckRow} */ r) =>
  `  ${failKind(r).padEnd(7)} ${r.id.padEnd(60)} ${r.error ?? (r.reasons ?? []).join('; ')}`;

/**
 * check.json's `manifest` with the gate keys Help › Gate reads: the project's gate, and
 * `detail: false` when the project writes no detail channel into new baselines (absent otherwise).
 * Both the CLI check (check/report.mjs) and the server's checks (serve/report-rows.mjs) record
 * them; the other keys of `prev` are kept.
 * @param {{ gate?: unknown, detail?: boolean }} manifest the run manifest the check ran with
 * @param {Record<string, unknown>} [prev] the `manifest` block to add them to
 * @returns {Record<string, unknown>}
 */
export function withGate(manifest, prev = {}) {
  /** @type {Record<string, unknown>} */
  const out = { ...prev, gate: manifest.gate };
  if (manifest.detail === false) out.detail = false;
  else delete out.detail;
  return out;
}
