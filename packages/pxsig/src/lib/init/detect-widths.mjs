/**
 * init/detect-widths.mjs — the breakpoint widths `pxsig init` offers for `capture.widths`, found in
 * the project before it asks (R12). Three places:
 * - width conditions in `@media` and `@container` queries (CSS, Sass, Less, and strings in
 *   vanilla-extract and other JS/TS files) under the stories folder and in the built Storybook's CSS;
 * - Storybook viewport presets: the running preview's, when the caller passes them, else a static
 *   read of `width: 'Npx'` in `<configDir>/preview.*`;
 * - design-system breakpoint tokens: DTCG groups named `breakpoint(s)` / `screen(s)`, exports named
 *   `breakpoints` / `screens`, Tailwind's `theme.screens` and `--breakpoint-*` custom properties.
 * It reads files and writes nothing, never outside the project folder (walk.mjs); every path it
 * reports is relative to that folder. Comments are ignored, and so is case.
 * A width is the first pixel of a band: `min-width: 768px` and `max-width: 767.98px` are both 768.
 */
import { basename } from 'node:path';
import { files, projectBase, read, rootIn } from './walk.mjs';
/** @import { DetectedWidths, DetectWidthsOptions, ViewportPreset, WidthCandidate, WidthSource } from '../../types/init.js' */

/** rem and em resolve against the 16px default. */
const ROOT_PX = 16;
/** Widths outside this range are not breakpoints (a typo, a print size). */
const MIN_W = 1;
const MAX_W = 8192;
/** The widths `capture.widths` accepts (design §2): a suggestion stays inside them. */
const CAPTURE_MIN = 200;
const CAPTURE_MAX = 3840;
const STYLE_EXT = /\.(css|scss|sass|less|css\.ts|ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const PREVIEW_FILE = /^preview\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const SCRIPT_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const NUM = String.raw`(\d+(?:\.\d+)?|\.\d+)`;
const UNIT = '(px|rem|em)';

/**
 * A length in CSS pixels, or null for any other unit.
 * @param {string} n
 * @param {string | undefined} unit
 */
function toPx(n, unit) {
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  if (!unit || unit.toLowerCase() === 'px') return v;
  return v * ROOT_PX;
}

/**
 * The first whole pixel of the band a bound opens: inclusive lower bounds round up, an exclusive
 * lower bound or an upper bound starts the band above it.
 * @param {number} px
 * @param {boolean} inclusiveLower true for `min-width`, `>=`; false for `max-width`, `>`, `<=`
 */
function bandStart(px, inclusiveLower) {
  const w = inclusiveLower ? Math.ceil(px) : Math.floor(px) + 1;
  return w >= MIN_W && w <= MAX_W ? w : null;
}

/**
 * Text without its comments: `/* … *\/` everywhere, and `//` to the end of the line when it starts
 * a line or follows a space or `;{}` (so `https://` in a string stays).
 * @param {string} text
 */
export function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[\s;{}])\/\/[^\n]*/g, '$1');
}

const SIZE = '(?:width|inline-size)';
const OP = '(>=|<=|>|<)';
/**
 * One pass over a text: an at-rule name, `(min-|max-width: N)`, `width OP N`, or `N OP width` (the
 * size only looked ahead at, so `400px <= width < 700px` gives both bounds).
 */
const QUERY = new RegExp(
  [
    '(@container)',
    '(@media)',
    String.raw`\(\s*(min|max)-${SIZE}\s*:\s*${NUM}${UNIT}`,
    String.raw`${SIZE}\s*${OP}\s*${NUM}${UNIT}`,
    String.raw`${NUM}${UNIT}\s*${OP}\s*(?=${SIZE})`,
  ].join('|'),
  'gi'
);
/** `width OP N`: `>=` and `<` give an inclusive lower bound for the band at N. */
const INCLUSIVE = new Set(['>=', '<']);
/** @type {Record<string, string>} `N OP width` read as `width OP' N` */
const FLIP = { '>=': '<=', '<=': '>=', '>': '<', '<': '>' };

/**
 * The width conditions in a style or script text, each as the band it opens and whether it sits in
 * a container query (the nearest `@container` / `@media` before it decides; neither is a media query,
 * as in a vanilla-extract `'@media'` key's condition string after it). One pass, front to back.
 * @param {string} text
 * @returns {{ width: number, kind: 'media' | 'container' }[]}
 */
export function queryWidths(text) {
  /** @type {{ width: number, kind: 'media' | 'container' }[]} */
  const found = [];
  /** @type {'media' | 'container'} */
  let kind = 'media';
  for (const m of stripComments(text).matchAll(QUERY)) {
    if (m[1] || m[2]) {
      kind = m[1] ? 'container' : 'media';
      continue;
    }
    /** @type {number | null} */
    let w = null;
    if (m[3]) w = bandStart(/** @type {number} */ (toPx(m[4], m[5])), m[3].toLowerCase() === 'min');
    else if (m[6]) w = bandStart(/** @type {number} */ (toPx(m[7], m[8])), INCLUSIVE.has(m[6]));
    else if (m[11])
      w = bandStart(/** @type {number} */ (toPx(m[9], m[10])), INCLUSIVE.has(FLIP[m[11]]));
    if (w != null) found.push({ width: w, kind });
  }
  return found;
}

const CSS_TOKEN = new RegExp(
  String.raw`(--(?:breakpoint|screen)s?-[\w-]+)\s*:\s*${NUM}${UNIT}`,
  'gi'
);

/**
 * `--breakpoint-*` / `--screen-*` custom properties (Tailwind 4's `@theme`, and the like).
 * @param {string} text
 * @returns {{ name: string, width: number }[]}
 */
export function cssTokenWidths(text) {
  const out = [];
  for (const m of stripComments(text).matchAll(CSS_TOKEN)) {
    const px = toPx(m[2], m[3]);
    const width = px == null ? null : bandStart(px, true);
    if (width != null) out.push({ name: m[1], width });
  }
  return out;
}

/**
 * The text of the `{…}` or `[…]` block that opens at `start`, brackets balanced (strings are not
 * parsed: a bracket inside a string can end it early, which only loses entries).
 * @param {string} text
 * @param {number} start index of the opening bracket
 */
function block(text, start) {
  const open = text[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === open) depth++;
    else if (text[i] === close && --depth === 0) return text.slice(start + 1, i);
  }
  return null;
}

const ENTRY = new RegExp(
  String.raw`(?:([\w$-]+|'[^']+'|"[^"]+")\s*:\s*)?(['"\x60]?)${NUM}(px|rem|em)?\2\s*(?=[,}\]\n]|$)`,
  'gi'
);

/**
 * The lengths in an object or array literal's text: `sm: 640`, `md: '48rem'`, `[640, 768]`.
 * A bare number is pixels. A `max:` entry (Tailwind's `{ max: '767px' }`) opens the band above it.
 * @param {string} body
 * @returns {{ name: string, width: number }[]}
 */
function literalWidths(body) {
  const out = [];
  let i = 0;
  for (const m of body.matchAll(ENTRY)) {
    const prev = m.index > 0 ? body[m.index - 1] : ' ';
    if (!m[1] && !/[\s,[{:]/.test(prev)) continue;
    const unquote = (/** @type {string} */ k) => k.replace(/^['"]|['"]$/g, '');
    let name = m[1] ? unquote(m[1]) : String(i);
    // Tailwind's `tablet: { max: '1023px' }`: named by the key that holds the range
    const holder = /(?:min|max)$/.test(name)
      ? /([\w$-]+|'[^']+'|"[^"]+")\s*:\s*\{[^{}]*$/.exec(body.slice(0, m.index))
      : null;
    if (holder) name = `${unquote(holder[1])}.${name}`;
    i++;
    const px = toPx(m[3], m[4]);
    const width = px == null ? null : bandStart(px, !/(^|\.)max$/.test(name));
    if (width != null) out.push({ name, width });
  }
  return out;
}

const EXPORT = /export\s+(?:const|let|var)\s+(breakpoints|screens)\b[^=;]*=\s*/gi;

/**
 * Lengths exported as `breakpoints` or `screens` from a JS/TS module.
 * @param {string} text
 * @returns {{ name: string, width: number }[]}
 */
export function exportedBreakpoints(text) {
  text = stripComments(text);
  const out = [];
  for (const m of text.matchAll(EXPORT)) {
    const at = m.index + m[0].length;
    if (text[at] !== '{' && text[at] !== '[') continue;
    const body = block(text, at);
    if (body != null)
      out.push(...literalWidths(body).map((e) => ({ ...e, name: `${m[1]}.${e.name}` })));
  }
  return out;
}

/**
 * Tailwind's `theme.screens` and `theme.extend.screens` in a `tailwind.config.*`.
 * @param {string} text
 * @returns {{ name: string, width: number }[]}
 */
export function tailwindScreens(text) {
  text = stripComments(text);
  const out = [];
  for (const m of text.matchAll(/\bscreens\s*:\s*\{/g)) {
    const body = block(text, m.index + m[0].length - 1);
    if (body != null)
      out.push(...literalWidths(body).map((e) => ({ ...e, name: `screens.${e.name}` })));
  }
  return out;
}

/**
 * A DTCG dimension's value in pixels: `"768px"`, `"48rem"`, or `{ value: 768, unit: "px" }`.
 * @param {unknown} v
 */
function dimensionPx(v) {
  if (typeof v === 'string') {
    const m = new RegExp(String.raw`^\s*${NUM}${UNIT}\s*$`, 'i').exec(v);
    return m ? toPx(m[1], m[2]) : null;
  }
  if (v && typeof v === 'object' && 'value' in v && 'unit' in v) {
    const { value, unit } = v;
    if (typeof value === 'number' && typeof unit === 'string' && /^(px|rem|em)$/i.test(unit))
      return toPx(String(value), unit);
  }
  return null;
}

const GROUP = /^(breakpoints?|screens?)$/i;

/**
 * Dimension tokens in a DTCG document's groups named `breakpoint(s)` or `screen(s)`, at any depth.
 * `$type` is inherited from the enclosing groups.
 * @param {unknown} doc a parsed tokens file
 * @returns {{ name: string, width: number }[]}
 */
export function dtcgBreakpoints(doc) {
  /** @type {{ name: string, width: number }[]} */
  const out = [];
  /**
   * @param {unknown} node
   * @param {string[]} path
   * @param {unknown} type
   * @param {boolean} inGroup
   */
  const walk = (node, path, type, inGroup) => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    const rec = /** @type {Record<string, unknown>} */ (node);
    const t = '$type' in rec ? rec.$type : type;
    if ('$value' in rec) {
      if (!inGroup || t !== 'dimension') return;
      const px = dimensionPx(rec.$value);
      const width = px == null ? null : bandStart(px, true);
      if (width != null) out.push({ name: path.join('.'), width });
      return;
    }
    for (const [k, v] of Object.entries(rec))
      if (!k.startsWith('$')) walk(v, [...path, k], t, inGroup || GROUP.test(k));
  };
  walk(doc, [], undefined, false);
  return out;
}

const PREVIEW_WIDTH = new RegExp(String.raw`\bwidth\s*:\s*['"\x60]${NUM}px['"\x60]`, 'gi');
const PREVIEW_NAME = /\bname\s*:\s*(['"`])([^'"`]+)\1/i;

/**
 * The index of the `{` that encloses `at`, or -1.
 * @param {string} text
 * @param {number} at
 */
function enclosing(text, at) {
  let depth = 0;
  for (let i = at - 1; i >= 0; i--) {
    if (text[i] === '}') depth++;
    else if (text[i] === '{' && depth-- === 0) return i;
  }
  return -1;
}

/**
 * Viewport widths written in a Storybook preview file (`styles: { width: '375px' }`), each with the
 * `name:` of the preset that holds it (the object around `styles`, written before or after it).
 * @param {string} text
 * @returns {{ name: string | null, width: number }[]}
 */
export function previewViewports(text) {
  text = stripComments(text);
  const out = [];
  for (const m of text.matchAll(PREVIEW_WIDTH)) {
    const width = bandStart(Number(m[1]), true);
    if (width == null) continue;
    let open = enclosing(text, m.index);
    if (open >= 0 && /\bstyles\s*:\s*$/i.test(text.slice(Math.max(0, open - 40), open)))
      open = enclosing(text, open);
    const body = open >= 0 ? block(text, open) : null;
    // the preset's own keys: nested objects (its `styles`) taken out
    let own = body ?? '';
    for (let prev = ''; prev !== own;) [prev, own] = [own, own.replace(/\{[^{}]*\}/g, '')];
    out.push({ name: PREVIEW_NAME.exec(own)?.[2] ?? null, width });
  }
  return out;
}

/**
 * Viewport presets read from a running preview (`parameters.viewport.viewports` / `options`).
 * @param {Record<string, ViewportPreset>} presets
 * @returns {{ name: string | null, width: number }[]}
 */
export function viewportWidths(presets) {
  const out = [];
  for (const [key, p] of Object.entries(presets ?? {})) {
    const w = p?.styles?.width;
    const px =
      typeof w === 'number'
        ? w
        : typeof w === 'string'
          ? (/^\s*(\d+(?:\.\d+)?)px\s*$/.exec(w)?.[1] ?? null)
          : null;
    const width = px == null ? null : bandStart(Number(px), true);
    if (width != null) out.push({ name: p?.name || key || null, width });
  }
  return out;
}

/**
 * The suggested `capture.widths` for breakpoints b₁ < … < bₙ (design §3.12): one width below the
 * first band, min(390, b₁ − 1); then the bᵢ, the first pixel of each band, at most four (the ones
 * seen in the most files, ties to the narrower); then 1280 for a desktop when no bᵢ is above 1024.
 * Breakpoints 1px apart are one (`max-width: 768px` and `min-width: 768px`): their weights add up
 * and the heavier's width stays, ties to the narrower. Breakpoints and suggested widths outside
 * 200..3840, the range `capture.widths` accepts, are left out.
 * @param {{ width: number, weight: number }[]} breakpoints
 * @returns {number[]}
 */
export function suggestWidths(breakpoints) {
  /** @type {{ width: number, weight: number, top: number, last: number }[]} */
  const merged = [];
  for (const b of [...breakpoints]
    .filter((b) => b.width >= CAPTURE_MIN && b.width <= CAPTURE_MAX)
    .sort((a, b) => a.width - b.width)) {
    const g = merged[merged.length - 1];
    if (g && b.width - g.last <= 1) {
      if (b.weight > g.top) [g.width, g.top] = [b.width, b.weight];
      g.weight += b.weight;
      g.last = b.width;
    } else merged.push({ ...b, top: b.weight, last: b.width });
  }
  if (!merged.length) return [];
  const chosen = [...merged]
    .sort((a, b) => b.weight - a.weight || a.width - b.width)
    .slice(0, 4)
    .map((b) => b.width);
  const out = new Set([Math.min(390, merged[0].width - 1), ...chosen]);
  if (merged[merged.length - 1].width <= 1024) out.add(1280);
  return [...out].filter((w) => w >= CAPTURE_MIN && w <= CAPTURE_MAX).sort((a, b) => a - b);
}

/**
 * Detect the project's candidate widths, and the suggestion made from its breakpoints (the media,
 * container and token widths; viewport presets are listed but suggest nothing).
 * @param {DetectWidthsOptions} opts
 * @returns {DetectedWidths}
 */
export function detectWidths({
  dir,
  srcRoot = 'src',
  configDir = null,
  staticDir = null,
  storeDir = null,
  viewports = null,
}) {
  /** @typedef {{ count: number, files: Set<string> }} Seen */
  /** @type {Map<number, { media: Seen, container: Seen, viewports: WidthSource[], tokens: { kind: 'token', file: string, name: string }[] }>} */
  const by = new Map();
  /** @param {number} w */
  const at = (w) => {
    let e = by.get(w);
    if (!e) {
      e = {
        media: { count: 0, files: new Set() },
        container: { count: 0, files: new Set() },
        viewports: [],
        tokens: [],
      };
      by.set(w, e);
    }
    return e;
  };
  /** @param {string} file @param {{ name: string, width: number }[]} list */
  const tokens = (file, list) => {
    for (const t of list) at(t.width).tokens.push({ kind: 'token', file, name: t.name });
  };
  /** @param {string} file @param {string} text */
  const queries = (file, text) => {
    for (const q of queryWidths(text)) {
      const s = at(q.width)[q.kind];
      s.count++;
      s.files.add(file);
    }
  };

  const base = projectBase(dir);
  if (base == null) return { candidates: [], suggestion: [] };
  const src = rootIn(base, srcRoot);
  const built = staticDir ? rootIn(base, staticDir) : null;
  const config = configDir ? rootIn(base, configDir) : null;
  const store = storeDir ? rootIn(base, storeDir) : null;
  /** @type {Set<string>} */
  const skip = new Set();
  for (const r of [built, store]) if (r != null && r !== '.') skip.add(r);
  for (const f of src == null ? [] : files(base, src, (n) => STYLE_EXT.test(n), skip)) {
    const text = read(base, f);
    if (text == null) continue;
    queries(f, text);
    tokens(f, cssTokenWidths(text));
    if (SCRIPT_EXT.test(f) && !basename(f).startsWith('tailwind.config.'))
      tokens(f, exportedBreakpoints(text));
  }
  if (built != null)
    for (const f of files(base, built, (n) => n.endsWith('.css'))) {
      const text = read(base, f);
      if (text != null) queries(f, text);
    }

  // `preview.*` at the top of the config folder only
  const top = (/** @type {string} */ n) => (config === '.' ? n : `${config}/${n}`);
  const presets = viewports
    ? viewportWidths(viewports)
    : config != null
      ? files(base, config, (n, f) => f === top(n) && PREVIEW_FILE.test(n)).flatMap((f) =>
          previewViewports(read(base, f) ?? '')
        )
      : [];
  for (const v of presets) at(v.width).viewports.push({ kind: 'storybook-viewport', name: v.name });

  // tokens files and Tailwind configs, in one walk of the project
  const tailwind = /^tailwind\.config\.(js|cjs|mjs|ts|cts|mts)$/;
  const tokenFile = (/** @type {string} */ n, /** @type {string} */ f) =>
    n.endsWith('.tokens.json') || /(^|\/)tokens\/.*\.json$/.test(f);
  for (const f of files(base, '.', (n, f) => tokenFile(n, f) || tailwind.test(n), skip)) {
    const text = read(base, f);
    if (text == null) continue;
    if (tailwind.test(basename(f))) {
      tokens(f, tailwindScreens(text));
      continue;
    }
    try {
      tokens(f, dtcgBreakpoints(JSON.parse(text)));
    } catch {
      // not JSON: not a tokens file
    }
  }

  /** @type {WidthCandidate[]} */
  const candidates = [];
  /** @type {{ width: number, weight: number }[]} */
  const breakpoints = [];
  for (const [width, e] of [...by].sort((a, b) => a[0] - b[0])) {
    /** @type {WidthSource[]} */
    const sources = [];
    if (e.media.count)
      sources.push({ kind: 'media', count: e.media.count, files: e.media.files.size });
    if (e.container.count)
      sources.push({ kind: 'container', count: e.container.count, files: e.container.files.size });
    sources.push(...e.viewports, ...e.tokens);
    candidates.push({ width, sources });
    const weight =
      e.media.files.size + e.container.files.size + new Set(e.tokens.map((t) => t.file)).size;
    if (weight) breakpoints.push({ width, weight });
  }
  return { candidates, suggestion: suggestWidths(breakpoints) };
}
