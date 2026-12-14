/**
 * init/detect-widths.mjs — the breakpoint widths `pxsig init` offers for `capture.widths`, found in
 * the project before it asks (R12). Three places:
 * - width conditions in `@media` and `@container` queries (CSS, Sass, Less, and strings in
 *   vanilla-extract and other JS/TS files) under the stories folder and in the built Storybook's CSS;
 * - Storybook viewport presets: the running preview's, when the caller passes them, else a static
 *   read of `width: 'Npx'` in `<configDir>/preview.*`;
 * - design-system breakpoint tokens: DTCG groups named `breakpoint(s)` / `screen(s)`, exports named
 *   `breakpoints` / `screens`, Tailwind's `theme.screens` and `--breakpoint-*` custom properties.
 * It reads files and writes nothing; every path it reports is relative to the project folder.
 * A width is the first pixel of a band: `min-width: 768px` and `max-width: 767.98px` are both 768.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
/** @import { DetectedWidths, DetectWidthsOptions, ViewportPreset, WidthCandidate, WidthSource } from '../../types/init.js' */

/** rem and em resolve against the 16px default. */
const ROOT_PX = 16;
/** Widths outside this range are not breakpoints (a typo, a print size). */
const MIN_W = 1;
const MAX_W = 8192;
/** Files larger than this are skipped (bundles, generated output). */
const MAX_BYTES = 1024 * 1024;
/** A walk stops after this many files. */
const MAX_FILES = 20000;
const STYLE_EXT = /\.(css|scss|sass|less|css\.ts|ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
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
  if (!unit || unit === 'px') return v;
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

const MIN_MAX = new RegExp(
  String.raw`\(\s*(min|max)-(?:width|inline-size)\s*:\s*${NUM}${UNIT}`,
  'g'
);
const RANGE_AFTER = new RegExp(
  String.raw`(?:width|inline-size)\s*(>=|<=|>|<)\s*${NUM}${UNIT}`,
  'g'
);
const RANGE_BEFORE = new RegExp(
  String.raw`${NUM}${UNIT}\s*(>=|<=|>|<)\s*(?:width|inline-size)`,
  'g'
);
/** `width OP N`: `>=` and `<` give an inclusive lower bound for the band at N. */
const INCLUSIVE = new Set(['>=', '<']);
/** @type {Record<string, string>} `N OP width` read as `width OP' N` */
const FLIP = { '>=': '<=', '<=': '>=', '>': '<', '<': '>' };

/**
 * The width conditions in a style or script text, each as the band it opens and whether it sits in
 * a container query (the nearest `@container` / `@media` before it decides; neither is a media query,
 * as in a vanilla-extract `'@media'` key's condition string after it).
 * @param {string} text
 * @returns {{ width: number, kind: 'media' | 'container' }[]}
 */
export function queryWidths(text) {
  /** @type {{ width: number, kind: 'media' | 'container', at: number }[]} */
  const found = [];
  /** @param {number} at @param {number | null} w */
  const add = (at, w) => {
    if (w == null) return;
    const before = text.slice(0, at);
    const kind =
      before.lastIndexOf('@container') > before.lastIndexOf('@media') ? 'container' : 'media';
    found.push({ width: w, kind, at });
  };
  for (const m of text.matchAll(MIN_MAX)) {
    const px = toPx(m[2], m[3]);
    if (px != null) add(m.index, bandStart(px, m[1] === 'min'));
  }
  for (const m of text.matchAll(RANGE_AFTER)) {
    const px = toPx(m[2], m[3]);
    if (px != null) add(m.index, bandStart(px, INCLUSIVE.has(m[1])));
  }
  for (const m of text.matchAll(RANGE_BEFORE)) {
    const px = toPx(m[1], m[2]);
    if (px != null) add(m.index, bandStart(px, INCLUSIVE.has(FLIP[m[3]])));
  }
  return found.sort((a, b) => a.at - b.at).map(({ width, kind }) => ({ width, kind }));
}

const CSS_TOKEN = new RegExp(
  String.raw`(--(?:breakpoint|screen)s?-[\w-]+)\s*:\s*${NUM}${UNIT}`,
  'g'
);

/**
 * `--breakpoint-*` / `--screen-*` custom properties (Tailwind 4's `@theme`, and the like).
 * @param {string} text
 * @returns {{ name: string, width: number }[]}
 */
export function cssTokenWidths(text) {
  const out = [];
  for (const m of text.matchAll(CSS_TOKEN)) {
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
  'g'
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

const EXPORT = /export\s+(?:const|let|var)\s+(breakpoints|screens)\b[^=;]*=\s*/g;

/**
 * Lengths exported as `breakpoints` or `screens` from a JS/TS module.
 * @param {string} text
 * @returns {{ name: string, width: number }[]}
 */
export function exportedBreakpoints(text) {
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
    const m = new RegExp(String.raw`^\s*${NUM}${UNIT}\s*$`).exec(v);
    return m ? toPx(m[1], m[2]) : null;
  }
  if (v && typeof v === 'object' && 'value' in v && 'unit' in v) {
    const { value, unit } = v;
    if (typeof value === 'number' && (unit === 'px' || unit === 'rem' || unit === 'em'))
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

const PREVIEW_WIDTH = new RegExp(String.raw`\bwidth\s*:\s*['"\x60]${NUM}px['"\x60]`, 'g');
const PREVIEW_NAME = /\bname\s*:\s*(['"`])([^'"`]+)\1/g;

/**
 * Viewport widths written in a Storybook preview file (`styles: { width: '375px' }`), each with the
 * `name:` written before it in the same preset, when there is one.
 * @param {string} text
 * @returns {{ name: string | null, width: number }[]}
 */
export function previewViewports(text) {
  const out = [];
  let from = 0;
  for (const m of text.matchAll(PREVIEW_WIDTH)) {
    const names = [...text.slice(from, m.index).matchAll(PREVIEW_NAME)];
    from = m.index + m[0].length;
    const px = Number(m[1]);
    const width = bandStart(px, true);
    if (width != null) out.push({ name: names.length ? names[names.length - 1][2] : null, width });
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
 * first band, min(390, b₁ − 1); then each bᵢ, the first pixel of its band, at most four (the ones
 * seen in the most files, ties to the narrower); then 1280 for a desktop when no bᵢ is above 1024.
 * @param {{ width: number, weight: number }[]} breakpoints
 * @returns {number[]}
 */
export function suggestWidths(breakpoints) {
  if (!breakpoints.length) return [];
  const chosen = [...breakpoints]
    .sort((a, b) => b.weight - a.weight || a.width - b.width)
    .slice(0, 4)
    .map((b) => b.width)
    .sort((a, b) => a - b);
  const below = Math.min(390, chosen[0] - 1);
  const out = new Set(below >= MIN_W ? [below, ...chosen] : chosen);
  if (chosen[chosen.length - 1] <= 1024) out.add(1280);
  return [...out].sort((a, b) => a - b);
}

/**
 * The files under `rel` (relative to `dir`) whose names pass `keep`: no symlinks, no `node_modules`
 * or dot folders, nothing over MAX_BYTES, at most MAX_FILES visited.
 * @param {string} dir
 * @param {string} rel
 * @param {(name: string, rel: string) => boolean} keep
 * @param {Set<string>} [skip] relative folders not to enter
 * @returns {string[]} relative paths, `/`-separated, sorted
 */
function files(dir, rel, keep, skip = new Set()) {
  /** @type {string[]} */
  const out = [];
  let seen = 0;
  /** @param {string} r */
  const visit = (r) => {
    /** @type {import('node:fs').Dirent[]} */
    let entries;
    try {
      entries = readdirSync(join(dir, r), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (seen >= MAX_FILES) return;
      const p = r === '.' || r === '' ? e.name : `${r}/${e.name}`;
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || e.name.startsWith('.') || skip.has(p)) continue;
        visit(p);
      } else if (e.isFile()) {
        seen++;
        if (keep(e.name, p)) out.push(p);
      }
    }
  };
  visit(rel.replace(/^\.\/+|\/+$/g, '') || '.');
  return out;
}

/**
 * A file's text, or null when it is missing or too large.
 * @param {string} dir
 * @param {string} rel
 */
function read(dir, rel) {
  try {
    const p = join(dir, rel);
    if (statSync(p).size > MAX_BYTES) return null;
    return readFileSync(p, 'utf8');
  } catch {
    return null;
  }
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

  const skip = new Set(staticDir ? [staticDir.replace(/^\.\/+|\/+$/g, '')] : []);
  for (const f of files(dir, srcRoot, (n) => STYLE_EXT.test(n), skip)) {
    const text = read(dir, f);
    if (text == null) continue;
    queries(f, text);
    tokens(f, cssTokenWidths(text));
    if (SCRIPT_EXT.test(f) && !basename(f).startsWith('tailwind.config.'))
      tokens(f, exportedBreakpoints(text));
  }
  if (staticDir)
    for (const f of files(dir, staticDir, (n) => n.endsWith('.css'))) {
      const text = read(dir, f);
      if (text != null) queries(f, text);
    }

  const presets = viewports
    ? viewportWidths(viewports)
    : configDir
      ? files(dir, configDir, (n) => /^preview\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(n)).flatMap(
          (f) => previewViewports(read(dir, f) ?? '')
        )
      : [];
  for (const v of presets) at(v.width).viewports.push({ kind: 'storybook-viewport', name: v.name });

  for (const f of files(
    dir,
    '.',
    (n, p) => n.endsWith('.tokens.json') || /(^|\/)tokens\/.*\.json$/.test(p),
    skip
  )) {
    const text = read(dir, f);
    if (text == null) continue;
    try {
      tokens(f, dtcgBreakpoints(JSON.parse(text)));
    } catch {
      // not JSON: not a tokens file
    }
  }
  for (const f of files(
    dir,
    '.',
    (n) => /^tailwind\.config\.(js|cjs|mjs|ts|cts|mts)$/.test(n),
    skip
  )) {
    const text = read(dir, f);
    if (text != null) tokens(f, tailwindScreens(text));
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
