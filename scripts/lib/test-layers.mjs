/**
 * test-layers.mjs — the test-layer census and its ratchet, as pure functions over the records
 * scripts/lib/test-layers-record.mjs writes (scripts/check-test-layers.mjs reads and writes files).
 *
 * A test file's layer is the highest it ran at: `in-process` (no process started), `process` (it,
 * or a CLI it ran, started a process) or `browser` (a browser was started). A file may run above
 * in process when the baseline records it there, or when it says why in a line of its own:
 * `// test-layer: browser — <why no lower layer can see what it tests>` (the reason at least 10
 * characters). Otherwise a test belongs at the lowest layer that can observe the behaviour
 * (CONTRIBUTING.md, "Test layers").
 */

/** @typedef {'in-process' | 'process' | 'browser'} Layer */
/** @typedef {{ file: string, top: boolean, processes: number, browsers: number, ms: number }} LayerRecord */
/** @typedef {{ layer: Layer, ms: number }} Observed */
/** @typedef {{ $description?: string, files: Record<string, Layer> }} LayerBaseline */
/** @typedef {{ file: string, layer: Layer, allowed: Layer }} LayerFailure */

/** @type {readonly Layer[]} */
export const LAYERS = ['in-process', 'process', 'browser'];

/** @param {Layer} layer */
const rank = (layer) => LAYERS.indexOf(layer);

/** @param {LayerRecord} r @returns {Layer} */
const layerOf = (r) => (r.browsers > 0 ? 'browser' : r.processes > 0 ? 'process' : 'in-process');

/**
 * Each test file's layer (the highest of its own and its children's records) and its time (the
 * test file's own process).
 * @param {LayerRecord[]} records
 * @returns {Map<string, Observed>}
 */
export function aggregate(records) {
  /** @type {Map<string, Observed>} */
  const out = new Map();
  for (const r of records) {
    const was = out.get(r.file) ?? { layer: 'in-process', ms: 0 };
    const layer = layerOf(r);
    out.set(r.file, {
      layer: rank(layer) > rank(was.layer) ? layer : was.layer,
      ms: r.top ? Math.max(was.ms, r.ms) : was.ms,
    });
  }
  return out;
}

const DECLARED = /test-layer:\s*(process|browser)\s*[—–-]+\s*(\S.{9,})/;

/**
 * The layer a test file declares for itself, with a reason, or null.
 * @param {string} text
 * @returns {Layer | null}
 */
export function declared(text) {
  const m = DECLARED.exec(text);
  return m ? /** @type {Layer} */ (m[1]) : null;
}

/**
 * The files that ran above the layer they may run at: the baseline's, or their own declared one.
 * @param {Map<string, Observed>} observed
 * @param {Record<string, Layer>} baseline
 * @param {(file: string) => Layer | null} declaredOf
 * @returns {LayerFailure[]}
 */
export function failures(observed, baseline, declaredOf) {
  /** @type {LayerFailure[]} */
  const out = [];
  for (const [file, { layer }] of observed) {
    if (layer === 'in-process') continue;
    const recorded = baseline[file] ?? 'in-process';
    const own = declaredOf(file) ?? 'in-process';
    const allowed = rank(own) > rank(recorded) ? own : recorded;
    if (rank(layer) > rank(allowed)) out.push({ file, layer, allowed });
  }
  return out.sort((a, b) => a.file.localeCompare(b.file));
}

/**
 * The baseline lowered to what ran: an observed file at a lower layer is lowered (dropped at in
 * process), a file that no longer exists is dropped; nothing is raised or added.
 * @param {Map<string, Observed>} observed
 * @param {Record<string, Layer>} baseline
 * @param {(file: string) => boolean} exists
 * @returns {Record<string, Layer>}
 */
export function lowered(observed, baseline, exists) {
  /** @type {Record<string, Layer>} */
  const out = {};
  for (const [file, was] of Object.entries(baseline).sort(([a], [b]) => a.localeCompare(b))) {
    if (!exists(file)) continue;
    const now = observed.get(file)?.layer;
    const layer = now && rank(now) < rank(was) ? now : was;
    if (layer !== 'in-process') out[file] = layer;
  }
  return out;
}

/** @param {string} file */
const groupOf = (file) => {
  const parts = file.split('/');
  return parts[0] === 'packages' ? parts.slice(0, 2).join('/') : parts[0];
};

/** @param {number} n @param {number} of */
const share = (n, of) => (of ? `${n} (${Math.round((n / of) * 100)}%)` : '0');

/**
 * The census as Markdown: test files per layer for each package and in all, then the slowest.
 * @param {Map<string, Observed>} observed
 * @param {number} [slowest]
 */
export function report(observed, slowest = 10) {
  /** @type {Map<string, Record<Layer, number>>} */
  const groups = new Map();
  /** @type {Record<Layer, number>} */
  const all = { 'in-process': 0, process: 0, browser: 0 };
  for (const [file, { layer }] of observed) {
    const g = groups.get(groupOf(file)) ?? { 'in-process': 0, process: 0, browser: 0 };
    g[layer] += 1;
    all[layer] += 1;
    groups.set(groupOf(file), g);
  }
  const row = (/** @type {string} */ name, /** @type {Record<Layer, number>} */ c) => {
    const n = c['in-process'] + c.process + c.browser;
    return `| ${name} | ${n} | ${share(c['in-process'], n)} | ${share(c.process, n)} | ${share(c.browser, n)} |`;
  };
  const lines = [
    '### Test layers',
    '',
    '| Files | Test files | In process | Starts a process | Starts a browser |',
    '|---|---|---|---|---|',
    ...[...groups].sort(([a], [b]) => a.localeCompare(b)).map(([g, c]) => row(g, c)),
    row('**All**', all),
    '',
    `Slowest ${slowest}:`,
    '',
    '| Test file | Layer | Seconds |',
    '|---|---|---|',
    ...[...observed]
      .sort(([, a], [, b]) => b.ms - a.ms)
      .slice(0, slowest)
      .map(([file, o]) => `| ${file} | ${o.layer} | ${(o.ms / 1000).toFixed(1)} |`),
  ];
  return `${lines.join('\n')}\n`;
}
