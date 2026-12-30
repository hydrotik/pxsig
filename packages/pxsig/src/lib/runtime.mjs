/**
 * lib/runtime.mjs — a row's `runtime` (docs/spec.md, "Runtime signals"): what a story's page said
 * while it rendered, as lib/capture/runtime.mjs read it, made bounded, with the home and workspace
 * folders, URLs, absolute paths and local hosts reduced (each message: lib/runtime-message.mjs);
 * its counts, and the check's lines about it. Errors fail the `runtime` gate (lib/enforcement);
 * warnings are alerts only.
 */
import { messageOf } from './runtime-message.mjs';
/** @import { CheckRow, RuntimeRead, RuntimeSignals } from '../types.js' */
/** @import { LocalRoots } from './runtime-message.mjs' */

/**
 * React's development warnings, as React 18 and 19 log them with `console.error`: the format string
 * (its first argument), React 18's `Warning: ` prefix removed. They appear only in development
 * builds, so the page records them as warnings (source `react`), never as errors. Each pattern is
 * anchored at the start of one of React's own messages and accepts the format (`%s`) or a value in
 * its place; anything else, `Warning: ` text of another library included, stays an error, and so
 * do React development messages not listed here, such as `Maximum update depth exceeded`.
 */
export const REACT_DEV_WARNINGS = [
  // Lists and keys
  /^Each child in a list should have a unique "key" prop/,
  /^Encountered two children with the same key, `/,
  /^(?:%s|[\w$.]+): `key` is not a prop\./,
  /^A props object containing a "key" prop is being spread into JSX/,
  // act() in tests
  /^An update to (?:%s|[\w$.]+) inside a test was not wrapped in act\(\.\.\.\)/,
  /^A suspended resource finished loading inside a test, but the event was not wrapped in act\(\.\.\.\)/,
  // DOM properties, attributes and event handlers
  /^Invalid DOM property `/,
  /^React does not recognize the `(?:%s|[^`]+)` prop on a DOM element\./,
  /^Invalid values? for props? (?:%s|\S+) on <(?:%s|[^>]+)> tag\./,
  /^(?:Invalid|Unknown) ARIA attribute `/,
  /^Invalid aria props? (?:%s|\S+) on <(?:%s|[^>]+)> tag\./,
  /^(?:Invalid|Unknown) event handler property `/,
  /^Unsupported (?:vendor-prefixed )?style property /,
  /^Received (?:`(?:%s|[^`]*)`|NaN|an empty string|the string `(?:%s|[^`]*)`) for (?:a non-boolean attribute|a boolean attribute|the boolean attribute|the `(?:%s|[^`]*)` attribute)/,
  // DOM nesting
  /^validateDOMNesting\(\.\.\.\): /,
  /^In HTML, (?:(?:whitespace )?text nodes|%s|<[^>]+>) cannot be a (?:child|descendant) of </,
  // Forms
  /^A component is changing (?:an uncontrolled input to be controlled|a controlled input to be uncontrolled)\./,
  /^You provided a `(?:value|checked)` prop to a form field without an `onChange` handler\./,
  /^`value` prop on `(?:%s|[^`]+)` should not be null\./,
  // Updates while rendering
  /^Cannot update a component \(`(?:%s|[^`]+)`\) while rendering a different component/,
  // Deprecated and legacy APIs (the renamed lifecycles React logs with console.warn already)
  /^Using UNSAFE_component\w+ in strict mode is not recommended/,
  /^(?:%s|[\w$.]+): Support for defaultProps will be removed from (?:function|memo) components/,
  /^Accessing element\.ref was removed in React 19\./,
  /^Function components cannot be given refs\./,
  // React 18's prop types
  /^Failed (?:%s|prop|context) type: /,
];

/** Messages kept per kind and entry; the rest are only counted. */
export const KEEP = 10;
/** Arguments the page keeps of a message, and characters of each (lib/capture/runtime.mjs). */
export const READ_PARTS = 8;
export const READ_PART_CHARS = 1000;

const SOURCES = new Set(['exception', 'rejection', 'console', 'react']);
/** @param {unknown} n */
const isCount = (n) => Number.isSafeInteger(n) && /** @type {number} */ (n) >= 0;

/**
 * A read as the page returned it, if it has the shape the hook writes (lib/capture/runtime.mjs),
 * bounded as the hook bounds it (`KEEP`, `READ_PARTS`, `READ_PART_CHARS`); null otherwise. The
 * hook is a writable property of the page's `window`, so a story can replace it: such a read
 * counts as not read (`unread`), never as a throw.
 * @param {unknown} v
 * @returns {RuntimeRead | null}
 */
export function readOf(v) {
  if (typeof v !== 'object' || v === null) return null;
  const r = /** @type {Record<string, unknown>} */ (v);
  /** @param {unknown} list */
  const messages = (list) => {
    if (!Array.isArray(list)) return null;
    /** @type {RuntimeRead['errors']} */
    const out = [];
    for (const m of list.slice(0, KEEP)) {
      if (typeof m !== 'object' || m === null) return null;
      const { source, parts } = /** @type {{ source?: unknown, parts?: unknown }} */ (m);
      if (typeof source !== 'string' || !SOURCES.has(source)) return null;
      if (!Array.isArray(parts) || !parts.every((p) => typeof p === 'string')) return null;
      out.push({
        source: /** @type {RuntimeRead['errors'][number]['source']} */ (source),
        parts: parts.slice(0, READ_PARTS).map((p) => p.slice(0, READ_PART_CHARS)),
      });
    }
    return out;
  };
  const errors = messages(r.errors);
  const warnings = messages(r.warnings);
  const { errorCount, warningCount, longTasks, longestMs } = r;
  if (!errors || !warnings || ![errorCount, warningCount, longTasks].every(isCount)) return null;
  if (typeof longestMs !== 'number' || !Number.isFinite(longestMs) || longestMs < 0) return null;
  return {
    errors,
    warnings,
    errorCount: /** @type {number} */ (errorCount),
    warningCount: /** @type {number} */ (warningCount),
    longTasks: /** @type {number} */ (longTasks),
    longestMs,
  };
}

/**
 * What lib/capture/runtime.mjs `readRuntime` and render.mjs's story switch give for a window that
 * could not be read: the read failed (the page navigating, the hook deleted or replaced, a `take`
 * that throws), took over 2 s, or is not the hook's shape (`readOf`). `runtimeOf` and `tailOf` make
 * it `unread`, as against null or undefined, no read taken.
 */
export const UNREADABLE = Object.freeze({ unreadable: /** @type {const} */ (true) });

/** What a row says when its page's messages could not be read: one warning. */
const UNREAD = () => ({ errors: [], warnings: [], unread: /** @type {const} */ (true) });

/**
 * The row's `runtime` from a read: undefined when no read was taken or nothing was said, `unread`
 * when the window could not be read (`UNREADABLE`, or anything else not the hook's shape).
 * @param {unknown} value the page's read
 * @param {LocalRoots} [roots] the folders its messages must not name (`localRoots`)
 * @returns {RuntimeSignals | undefined}
 */
export function runtimeOf(value, roots) {
  if (value === null || value === undefined) return undefined;
  const read = readOf(value);
  if (!read) return UNREAD();
  const pick = (/** @type {RuntimeRead['errors']} */ list) =>
    list.slice(0, KEEP).map((m) => ({ source: m.source, message: messageOf(m.parts, roots) }));
  const errors = pick(read.errors ?? []);
  const warnings = pick(read.warnings ?? []);
  const moreErrors = Math.max(0, (read.errorCount ?? 0) - errors.length);
  const moreWarnings = Math.max(0, (read.warningCount ?? 0) - warnings.length);
  const long = read.longTasks ?? 0;
  if (!errors.length && !warnings.length && !moreErrors && !moreWarnings && !long) return undefined;
  return {
    errors,
    warnings,
    ...(moreErrors || moreWarnings ? { more: { errors: moreErrors, warnings: moreWarnings } } : {}),
    ...(long ? { longTasks: { count: long, longestMs: Math.round(read.longestMs ?? 0) } } : {}),
  };
}

/**
 * What a story switch's windows add to the last story's `runtime` (render.mjs: what it said after
 * its read and while Storybook tore it down), and whether one could not be read (`UNREADABLE`, or
 * not the hook's shape; `fresh`: the last story is `unread`, and the next entry starts on a fresh
 * page). null or undefined, no read taken, adds nothing.
 * @param {readonly unknown[]} tail the windows as the page returned them
 * @param {LocalRoots} [roots]
 * @returns {{ runtime: RuntimeSignals | undefined, fresh: boolean }}
 */
export function tailOf(tail, roots) {
  /** @type {RuntimeSignals | undefined} */
  let runtime;
  let fresh = false;
  for (const w of tail) {
    if (w === null || w === undefined) continue;
    const read = readOf(w);
    if (!read) fresh = true;
    runtime = mergeRuntime(runtime, read ? runtimeOf(read, roots) : UNREAD());
  }
  return { runtime, fresh };
}

/**
 * Two renders' or windows' `runtime` as one (a story's teardown after its read, a retry's render):
 * the lists kept up to `KEEP`, the rest counted, long tasks added up, `unread` if either was.
 * @param {RuntimeSignals | undefined} a
 * @param {RuntimeSignals | undefined} b
 * @returns {RuntimeSignals | undefined}
 */
export function mergeRuntime(a, b) {
  if (!a || !b) return a ?? b;
  const join = (/** @type {'errors' | 'warnings'} */ k) => {
    const all = [...a[k], ...b[k]];
    return {
      kept: all.slice(0, KEEP),
      more: all.length - Math.min(all.length, KEEP) + (a.more?.[k] ?? 0) + (b.more?.[k] ?? 0),
    };
  };
  const errors = join('errors');
  const warnings = join('warnings');
  const count = (a.longTasks?.count ?? 0) + (b.longTasks?.count ?? 0);
  return {
    errors: errors.kept,
    warnings: warnings.kept,
    ...(errors.more || warnings.more
      ? { more: { errors: errors.more, warnings: warnings.more } }
      : {}),
    ...(count
      ? {
          longTasks: {
            count,
            longestMs: Math.max(a.longTasks?.longestMs ?? 0, b.longTasks?.longestMs ?? 0),
          },
        }
      : {}),
    ...(a.unread || b.unread ? { unread: true } : {}),
  };
}

/**
 * How many errors and warnings a row's `runtime` holds (the ones kept and the ones only counted);
 * every long task is one warning, and so is a page whose messages could not be read (`unread`).
 * @param {RuntimeSignals | null | undefined} rt
 */
export function runtimeCounts(rt) {
  if (!rt) return { errors: 0, warnings: 0 };
  return {
    errors: rt.errors.length + (rt.more?.errors ?? 0),
    warnings:
      rt.warnings.length +
      (rt.more?.warnings ?? 0) +
      (rt.longTasks?.count ?? 0) +
      (rt.unread ? 1 : 0),
  };
}

/**
 * A row's runtime counts: `runtimeCounts` of its `runtime`, nothing for a skipped row (its
 * `runtime` is an earlier check's, and the counts are of the checked rows: docs/spec.md, "Runtime
 * signals"). The engine's `counts` (crates/pxsig-cli/src/report_runtime.rs) and the dashboard's
 * `runtimeCounts` (src/inspector/runtime-counts.ts) are the same rule, held to it by
 * test/fixtures/runtime-counts.json.
 * @param {{ skipped?: boolean, runtime?: RuntimeSignals | null }} row
 */
export const rowRuntimeCounts = (row) => runtimeCounts(row.skipped ? undefined : row.runtime);

/** @param {number} n @param {string} one @param {string} many */
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The check's runtime lines: one per entry with an error (it fails the `runtime` gate), then one
 * line for the entries with warnings only (alerts). Nothing when no row has either.
 * @param {readonly CheckRow[]} rows the checked rows
 * @param {{ off?: boolean }} [gate] the runtime gate is off: the errors are listed, not failing
 */
export function runtimeLines(rows, { off = false } = {}) {
  /** @type {string[]} */
  const out = [];
  const withErrors = rows.filter((r) => rowRuntimeCounts(r).errors > 0);
  for (const r of withErrors.slice(0, 20)) {
    const rt = /** @type {RuntimeSignals} */ (r.runtime);
    const n = runtimeCounts(rt).errors;
    out.push(
      `  RUNTIME ${r.id.padEnd(60)} ${rt.errors[0]?.message ?? 'error'}${n > 1 ? ` (+${n - 1} more)` : ''}`
    );
  }
  if (withErrors.length > 20) out.push(`  … ${withErrors.length - 20} more with runtime errors`);
  if (withErrors.length && off)
    out.push(
      `[check] runtime: ${plural(withErrors.length, 'entry', 'entries')} with errors; the runtime gate is off (enforcement.gates.runtime), so they do not fail the check`
    );
  const warned = rows.filter(
    (r) => rowRuntimeCounts(r).errors === 0 && rowRuntimeCounts(r).warnings > 0
  );
  if (warned.length)
    out.push(
      `[check] runtime: ${plural(warned.length, 'entry', 'entries')} with warnings only (console.warn, React development warnings, tasks over 50 ms, a page not read): alerts, never a failure (${warned
        .slice(0, 3)
        .map((r) => r.id)
        .join(', ')}${warned.length > 3 ? ', …' : ''})`
    );
  return out;
}

/**
 * The summary line's runtime part, ` · runtime 2 errors, 3 warnings`, or '' when no row has any.
 * @param {readonly CheckRow[]} rows the checked rows
 */
export function runtimeText(rows) {
  let errors = 0;
  let warnings = 0;
  for (const r of rows) {
    const c = rowRuntimeCounts(r);
    errors += c.errors;
    warnings += c.warnings;
  }
  if (!errors && !warnings) return '';
  return ` · runtime ${plural(errors, 'error', 'errors')}, ${plural(warnings, 'warning', 'warnings')}`;
}

/**
 * The renders `check --update` writes no baseline from: those whose page had a runtime error,
 * each with why; none when the run's runtime gate is `off`.
 * @param {readonly { id?: string, png?: string | null, runtime?: RuntimeSignals }[]} results
 * @param {string} gate the runtime gate's setting for this run (`enforce`, `warn` or `off`)
 * @returns {{ id: string, why: string }[]}
 */
export function runtimeRefused(results, gate) {
  if (gate === 'off') return [];
  return results
    .filter((r) => r.png && r.id && runtimeCounts(r.runtime).errors > 0)
    .map((r) => ({
      id: /** @type {string} */ (r.id),
      why: `runtime error: ${r.runtime?.errors[0]?.message ?? 'error'}`,
    }));
}
