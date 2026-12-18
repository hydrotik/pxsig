/**
 * responsive.mjs — the widths every story is captured at in a width suite (docs/configuration.md,
 * "responsive"), and their settings:
 *
 *   capture.widths            the project's widths, in configured order ([] or absent: none)
 *   suites.<name>.widths      true (capture.widths) or a list: marks a width suite
 *   suites.<name>.modes       the suite's modes; absent: the default mode only; "all": every mode
 *   responsive.defaultWidth   the width a group shows first; default: the first width
 *   responsive.reviewEveryWidth  every changed width viewed before a group's Approve
 *
 * The suite `responsive` is built in: a project with `capture.widths` and no `suites.responsive`
 * has it as `{ "widths": true }`. Nothing here renders, approves or writes.
 */
import { SetupError } from './workspace/core.mjs';
/** @import { Config, Mode } from '../types.js' */

/** The narrowest and widest width, in CSS pixels. */
export const WIDTH_MIN = 200;
export const WIDTH_MAX = 3840;

/** The built-in width suite's name. */
export const RESPONSIVE_SUITE = 'responsive';

/** What a width list must be, for error messages. */
export const WIDTHS_ARE = `a list of different whole numbers from ${WIDTH_MIN} to ${WIDTH_MAX}`;

/**
 * Whether a value is a width list: different whole numbers in range, in any order (an empty list
 * is one: no widths).
 * @param {unknown} v
 * @returns {v is number[]}
 */
export const isWidthList = (v) =>
  Array.isArray(v) &&
  v.every((w) => Number.isInteger(w) && w >= WIDTH_MIN && w <= WIDTH_MAX) &&
  new Set(v).size === v.length;

/**
 * The suite's widths: null when `name` is not a width suite; `[]` for the built-in `responsive`
 * suite of a project with no widths (it renders nothing). Read after `checkResponsiveConfig`.
 * @param {Pick<Config, 'capture' | 'suites'>} config
 * @param {string} name
 * @returns {number[] | null}
 */
export function suiteWidths(config, name) {
  const s = config.suites?.[name];
  const own = config.capture?.widths ?? [];
  if (!s) return name === RESPONSIVE_SUITE ? own : null;
  if (s.widths === true) return own;
  return Array.isArray(s.widths) ? s.widths : null;
}

/**
 * The modes a width entry renders in: a story's `widthModes` or a suite's `modes`. Absent or
 * "default": the default mode; "all": every mode; a list: those of them that exist.
 * @param {'default' | 'all' | string[] | null | undefined} spec
 * @param {Record<string, Mode>} modes
 * @param {string} defaultMode
 * @returns {string[]}
 */
export function widthModes(spec, modes, defaultMode) {
  if (spec == null || spec === 'default') return [defaultMode];
  if (spec === 'all') return Object.keys(modes);
  return [...new Set(spec)].filter((m) => modes[m]);
}

/**
 * The suites with the built-in `responsive` added when the project has widths and no suite of
 * that name.
 * @param {Pick<Config, 'capture' | 'suites'>} config
 * @returns {Config['suites']}
 */
export function withBuiltInSuite(config) {
  const suites = config.suites ?? {};
  return config.capture?.widths?.length && !suites[RESPONSIVE_SUITE]
    ? { ...suites, [RESPONSIVE_SUITE]: { widths: true } }
    : suites;
}

/**
 * The responsive settings, resolved: the `responsive` suite's widths in configured order, the
 * width shown first and the review flag.
 * @param {Pick<Config, 'capture' | 'suites' | 'responsive'>} config
 * @returns {{ widths: number[], defaultWidth: number | null, reviewEveryWidth: boolean }}
 */
export function responsiveSettings(config) {
  const widths = suiteWidths(config, RESPONSIVE_SUITE) ?? [];
  return {
    widths,
    defaultWidth: config.responsive?.defaultWidth ?? widths[0] ?? null,
    reviewEveryWidth: config.responsive?.reviewEveryWidth === true,
  };
}

/**
 * Check the width keys of a merged config (a SetupError naming the key, like every other config
 * check): the width lists, each suite's `widths` and `modes`, `responsive.*`, and that no width id
 * (`@<mode>-<width>`) is the id of a mode some project defines (a mode named `dark-390`).
 * @param {Config} config
 * @param {Record<string, Mode>} modes
 * @param {string} project
 */
export function checkResponsiveConfig(config, modes, project) {
  const bad = (/** @type {string} */ msg) => {
    throw new SetupError(`project "${project}": ${msg}`);
  };
  const own = config.capture?.widths;
  if (own != null && !isWidthList(own)) bad(`capture.widths must be ${WIDTHS_ARE}`);
  /** @type {number[]} */
  const every = [...(own ?? [])];
  for (const [name, s] of Object.entries(config.suites ?? {})) {
    if (s?.widths != null && s.widths !== true && !isWidthList(s.widths))
      bad(`suites.${name}.widths must be true or ${WIDTHS_ARE}`);
    if (Array.isArray(s?.widths)) every.push(...s.widths);
    for (const k of /** @type {const} */ (['modes', 'addModes'])) {
      const v = s?.[k];
      if (v != null && v !== 'all' && !(Array.isArray(v) && v.every((m) => typeof m === 'string')))
        bad(`suites.${name}.${k} must be a list of mode names or "all"`);
    }
  }
  const r = config.responsive;
  if (r != null) {
    if (typeof r !== 'object' || Array.isArray(r)) bad('responsive must be an object');
    if (r.reviewEveryWidth != null && typeof r.reviewEveryWidth !== 'boolean')
      bad('responsive.reviewEveryWidth must be true or false');
    if (r.defaultWidth != null) {
      const { widths } = responsiveSettings(config);
      if (config.suites?.[RESPONSIVE_SUITE] && suiteWidths(config, RESPONSIVE_SUITE) == null)
        bad(
          `responsive.defaultWidth is set, but suites.${RESPONSIVE_SUITE} has no widths: add "widths": true to it`
        );
      if (!widths.includes(r.defaultWidth))
        bad(
          `responsive.defaultWidth ${JSON.stringify(r.defaultWidth)} is not one of the responsive suite's widths (${widths.join(', ') || 'none set'})`
        );
    }
  }
  for (const m of Object.keys(modes))
    for (const w of new Set(every))
      if (modes[`${m}-${w}`])
        bad(
          `width ${w} in mode "${m}" makes the entry id of mode "${m}-${w}" (@${m}-${w}): rename that mode`
        );
}
