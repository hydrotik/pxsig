/**
 * init/answer-readers.mjs — how lib/init/questions.mjs reads an answer: a typed string, or a JSON
 * value from an answers file, to a checked value; a bad one is a SetupError naming the key. Also
 * the dotted-path helpers its patches are made with. Pure.
 */
import { SetupError } from '../workspace/core.mjs';

/** @typedef {Record<string, unknown>} Config */

/** The gate levels of perf.gate, lowest first, and its environments. */
export const PERF_LEVELS = /** @type {const} */ (['off', 'report', 'warn', 'fail']);
export const PERF_ENVS = /** @type {const} */ (['default', 'ci', 'container']);
/** The widths capture.widths accepts. */
export const WIDTH_MIN = 200;
export const WIDTH_MAX = 3840;
const NAME = /^[a-z0-9-]+$/;

/**
 * @param {string} key
 * @param {string} message
 * @param {unknown[]} [choices]
 */
export const bad = (key, message, choices) =>
  new SetupError(`${key}: ${message}`, {
    code: 'init-answer',
    ...(choices ? { choices: choices.map(String) } : {}),
  });

/**
 * The value at a dotted path, or undefined.
 * @param {Config} obj
 * @param {string} path
 */
export function getPath(obj, path) {
  /** @type {unknown} */
  let o = obj;
  for (const k of path.split('.')) {
    if (!isObject(o)) return undefined;
    o = o[k];
  }
  return o;
}

/**
 * A patch holding one value at a dotted path.
 * @param {string} path
 * @param {unknown} value
 * @returns {Config}
 */
export const at = (path, value) =>
  /** @type {Config} */ (
    path.split('.').reduceRight((/** @type {unknown} */ inner, k) => ({ [k]: inner }), value)
  );

/**
 * @param {unknown} v
 * @returns {v is Config}
 */
export const isObject = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

/**
 * `patch` merged into `config`: objects merge key by key, anything else (arrays included) replaces.
 * Neither input is changed.
 * @param {Config} config
 * @param {Config} patch
 * @returns {Config}
 */
export function mergePatch(config, patch) {
  /** @type {Config} */
  const out = { ...config };
  for (const [k, v] of Object.entries(patch)) {
    const was = out[k];
    out[k] = isObject(v) && isObject(was) ? mergePatch(was, v) : v;
  }
  return out;
}

/** @param {string} key */
export const text =
  (key, { max = 0 } = {}) =>
  /** @param {unknown} raw */
  (raw) => {
    if (typeof raw !== 'string' || !raw.trim()) throw bad(key, 'must be text');
    const v = raw.trim();
    if (max && v.length > max) throw bad(key, `must be at most ${max} characters`);
    return v;
  };

/** A path, or null for "none". @param {string} key */
export const pathOrNone =
  (key) =>
  /** @param {unknown} raw */
  (raw) => {
    if (raw === null || (typeof raw === 'string' && /^(none|-)$/i.test(raw.trim()))) return null;
    return text(key)(raw);
  };

/** @param {string} key */
export const yesNo =
  (key) =>
  /** @param {unknown} raw */
  (raw) => {
    if (typeof raw === 'boolean') return raw;
    const s = String(raw).trim().toLowerCase();
    if (['y', 'yes', 'on', 'true'].includes(s)) return true;
    if (['n', 'no', 'off', 'false'].includes(s)) return false;
    throw bad(key, 'must be yes or no', ['yes', 'no']);
  };

/** @param {string} key @param {readonly unknown[]} choices */
export const oneOf =
  (key, choices) =>
  /** @param {unknown} raw */
  (raw) => {
    const v = typeof raw === 'string' ? raw.trim() : raw;
    if (!choices.includes(v)) throw bad(key, `must be one of ${choices.join(', ')}`, [...choices]);
    return v;
  };

/**
 * A list: an array, or text split on commas and spaces; "none" is the empty list.
 * @param {unknown} raw
 */
export const list = (raw) =>
  Array.isArray(raw)
    ? /** @type {unknown[]} */ (raw)
    : typeof raw === 'string' && !/^none$/i.test(raw.trim())
      ? raw.split(/[\s,]+/).filter(Boolean)
      : typeof raw === 'string'
        ? []
        : null;

/** @param {string} key @param {unknown} raw */
export function readWidths(key, raw) {
  const items = list(raw);
  if (!items) throw bad(key, 'must be a list of widths, e.g. 390,768,1280, or none');
  const widths = items.map(Number);
  for (const w of widths)
    if (!Number.isInteger(w) || w < WIDTH_MIN || w > WIDTH_MAX)
      throw bad(key, `each width must be a whole number from ${WIDTH_MIN} to ${WIDTH_MAX}`);
  if (new Set(widths).size !== widths.length) throw bad(key, 'each width may appear once');
  return widths;
}

/**
 * Modes: an object as the config holds it, or `name=globals,…` (`light=theme:light,dark=theme:dark`).
 * @param {unknown} raw
 */
export function readModes(raw) {
  /** @type {Config} */
  let modes;
  if (isObject(raw)) modes = raw;
  else if (typeof raw === 'string') {
    modes = {};
    for (const part of raw.split(/[\s,]+/).filter(Boolean)) {
      const [name, globals = ''] = part.split('=');
      modes[name] = { globals };
    }
  } else throw bad('modes', 'must be modes, e.g. light=theme:light,dark=theme:dark');
  const names = Object.keys(modes);
  if (!names.length) throw bad('modes', 'needs at least one mode');
  for (const n of names) {
    if (!NAME.test(n)) throw bad('modes', `"${n}" must be lowercase letters, digits and dashes`);
    if (!isObject(modes[n])) throw bad('modes', `"${n}" must be an object`);
  }
  return modes;
}

/**
 * perf.gate: an object, or `ci=warn,container=fail`; environments not named keep their level in
 * `base`.
 * @param {unknown} raw
 * @param {Record<string, unknown>} base
 */
export function readPerfGate(raw, base) {
  /** @type {Record<string, unknown>} */
  let given;
  if (isObject(raw)) given = raw;
  else if (typeof raw === 'string')
    given = Object.fromEntries(
      raw
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((p) => /** @type {[string, string]} */ ([p.split('=')[0], p.split('=')[1] ?? '']))
    );
  else throw bad('perf.gate', 'must be e.g. default=report,ci=warn,container=warn');
  for (const [env, level] of Object.entries(given)) {
    if (!(/** @type {readonly string[]} */ (PERF_ENVS).includes(env)))
      throw bad('perf.gate', `unknown environment "${env}"`, [...PERF_ENVS]);
    oneOf(`perf.gate.${env}`, PERF_LEVELS)(level);
  }
  return { ...base, ...given };
}

/**
 * An answer as `--set` takes it.
 * @param {unknown} v
 * @returns {string}
 */
export function shown(v) {
  if (Array.isArray(v)) return v.join(',') || 'none';
  if (isObject(v))
    return Object.entries(v)
      .map(([k, x]) => `${k}=${shown(isObject(x) ? (x.globals ?? '') : x)}`)
      .join(',');
  if (typeof v === 'string') return v || 'none';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return typeof v === 'number' ? String(v) : 'none';
}

/** @param {unknown} a @param {unknown} b */
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
