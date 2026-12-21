/**
 * init/question-table.mjs — the questions `pxsig init` asks, in order (design §3.12), as data.
 * lib/init/questions.mjs applies the rules every question shares; each row here says only:
 * - `current(c)`: the answer the config gives now, or undefined when the config does not set it;
 * - `fallback(c)`: the default shown when it does not (what was detected, else the built-in);
 * - `read`: an answer (typed text or a JSON value) to a checked value;
 * - `ops(v, c)`: the operations an answer makes, each on one config key (default: set `key`);
 * - `removes(c)`: the keys a removal takes out (default: `key`);
 * - `needed(c)`: Enter still writes the default, because an earlier answer changed what this one
 *   depends on (new widths need an order; new modes need a default mode that is one of them);
 * - `follows(v, c)`: keys of the config an answer's `needed` follow-up would change (an agent's
 *   answer is refused whole when one is set);
 * - `enterOk(v, c)`: whether Enter may write the default shown on an absent key without making a
 *   key the config has invalid (detected widths without its defaultWidth, say);
 * - `personOnly`: answers only a person may give, and when.
 * `c.next` is the config with this run's operations so far, `c.changed` the keys they wrote.
 */
import {
  PERF_ENVS,
  PERF_LEVELS,
  WIDTH_MAX,
  WIDTH_MIN,
  bad,
  getPath,
  isObject,
  list,
  oneOf,
  pathOrNone,
  readModes,
  readPerfGate,
  readWidths,
  text,
  yesNo,
} from './answer-readers.mjs';

/**
 * @typedef {Record<string, unknown>} Config
 * @typedef {{ op: 'set', key: string, value: unknown } | { op: 'remove', key: string }} Op
 * @typedef {{ width: number, sources: { kind: string }[] }} WidthCandidate
 * @typedef {{
 *   srcRoot?: string | null,
 *   storybook?: { configDir?: string | null, staticDir?: string | null },
 *   modes?: Record<string, { globals?: string, colorScheme?: string }> | null,
 *   reactCompiler?: string | null,
 *   widths?: { candidates: WidthCandidate[], suggestion: number[] } | null,
 * }} Detected
 * @typedef {{ config: Config, next: Config, changed: Set<string>, explicit: Set<string>, dirName: string, detected: Detected }} Ctx
 * @typedef {{
 *   key: string,
 *   ask: string,
 *   choices?: (c: Ctx) => unknown[],
 *   action?: string,
 *   current: (c: Ctx) => unknown,
 *   fallback: (c: Ctx) => unknown,
 *   detect?: (c: Ctx) => unknown,
 *   when?: (c: Ctx) => boolean,
 *   needed?: (c: Ctx) => boolean,
 *   keep?: boolean,
 *   follows?: (v: unknown, c: Ctx) => string[],
 *   enterOk?: (v: unknown, c: Ctx) => boolean,
 *   personOnly?: { when: string, now: (c: Ctx) => boolean, refuse: (v: unknown, c: Ctx) => boolean },
 *   read: (raw: unknown, c: Ctx) => unknown,
 *   ops?: (v: unknown, c: Ctx) => Op[],
 *   removes?: (c: Ctx) => string[],
 * }} Question
 */

const PERF_GATE_DEFAULT = { default: 'report', ci: 'warn', container: 'warn' };
export const GATES = ['visual', 'a11y', 'verify', 'env', 'doctor', 'stale'];
const BUILT_IN_MODES = { default: { globals: '', colorScheme: 'light' } };

/** @param {string} key @param {unknown} value @returns {Op} */
const set = (key, value) => ({ op: 'set', key, value });
/** @param {string} key @returns {Op} */
const remove = (key) => ({ op: 'remove', key });
/** The config's value at a key. @param {string} key */
const cfg = (key) => (/** @type {Ctx} */ c) => getPath(c.config, key);
/** @param {unknown} v */
const fixed = (v) => () => v;
/** @param {readonly unknown[]} xs */
const options = (xs) => () => [...xs];

/** The widths after this run's answers so far. @param {Ctx} c */
const widthsOf = (c) => {
  const w = getPath(c.next, 'capture.widths');
  return Array.isArray(w) ? /** @type {number[]} */ (w) : [];
};
const hasWidths = (/** @type {Ctx} */ c) => widthsOf(c).length > 0;
/** The modes after this run's answers so far. @param {Ctx} c */
const modesOf = (c) => {
  const m = c.next.modes;
  return isObject(m) ? m : BUILT_IN_MODES;
};
/** Whether the config has a key. @param {Ctx} c @param {string} key */
const has = (c, key) => getPath(c.config, key) !== undefined;
/** Whether modes keep the config's default mode (or it has none). @param {Ctx} c @param {unknown} v */
const keepsDefault = (c, v) => {
  const d = c.config.defaultMode;
  return d == null || (isObject(v) && typeof d === 'string' && d in v);
};
/** The modes, and the config's own default mode (modes from the workspace). @param {Ctx} c */
const modeChoices = (c) => {
  const d = c.config.defaultMode;
  return [...new Set([...Object.keys(modesOf(c)), ...(typeof d === 'string' ? [d] : [])])];
};
/** Whether a config turns every React feature off. @param {Config} cfg */
const offIn = (cfg) => cfg.react === false || cfg.react === 'off';
/** Whether the config turns every React feature off. @param {Ctx} c */
const reactOff = (c) => offIn(c.config);
/** perf.gate as the config sets it, over the defaults. @param {Ctx} c */
function gateOf(c) {
  const g = getPath(c.config, 'perf.gate');
  return { ...PERF_GATE_DEFAULT, ...(isObject(g) ? g : {}) };
}
/** The gates the config has on warn, by gates or by default (a11y aside: enforcement/resolve.mjs). @param {Ctx} c */
function warnedGates(c) {
  const e = c.config.enforcement;
  const g = isObject(e) && isObject(e.gates) ? e.gates : {};
  const d = isObject(e) ? e.default : undefined;
  return GATES.filter((k) => (g[k] ?? (k === 'a11y' ? undefined : d)) === 'warn');
}
/**
 * Turning a check off loosens it, as lowering a gate does. `on` reads whether the config has it on
 * (default: any value but false). @param {string} key @param {(c: Ctx) => boolean} [on]
 */
function offIsPersonOnly(key, on = (c) => getPath(c.config, key) !== false) {
  return {
    when: 'turning it off',
    now: on,
    refuse: (/** @type {unknown} */ v, /** @type {Ctx} */ c) => v === false && on(c),
  };
}
/**
 * The React probe as a run reads it (lib/react/config.mjs `reactSettings`): off under
 * `react: false`, or a false `perf.probe` or `react.renders` (its older name); `react.renders: true`
 * alone sets it on. @param {Ctx} c
 */
function probeCurrent(c) {
  const probe = getPath(c.config, 'perf.probe');
  const renders = getPath(c.config, 'react.renders');
  if (reactOff(c) || probe === false || renders === false) return false;
  return probe ?? (renders === true ? true : undefined);
}
/** Turning the probe off is a person's answer only while it is on (as offIsPersonOnly). */
const probeOffIsPersonOnly = {
  when: 'turning it off',
  now: (/** @type {Ctx} */ c) => probeCurrent(c) !== false,
  refuse: (/** @type {unknown} */ v, /** @type {Ctx} */ c) =>
    v === false && probeCurrent(c) !== false,
};
/** A width list: set, or removed when empty. @param {string} key */
const widthOps = (key) => (/** @type {unknown} */ v) =>
  Array.isArray(v) && v.length ? [set(key, v)] : [remove(key)];

/** A plain question: the config's value is the answer. @param {string} key @param {Partial<Question>} rest @returns {Question} */
const plain = (key, rest) => ({
  key,
  ask: key,
  current: cfg(key),
  fallback: fixed(null),
  read: text(key),
  ...rest,
});

/** @type {Question[]} */
export const QUESTIONS = [
  plain('name', { ask: 'Project name', fallback: (c) => c.dirName }),
  plain('label', {
    ask: 'Title in the dashboard',
    fallback: (c) => c.next.name ?? c.dirName,
    read: text('label', { max: 60 }),
  }),
  plain('srcRoot', {
    ask: 'Stories folder',
    fallback: (c) => c.detected.srcRoot ?? 'src',
    detect: (c) => c.detected.srcRoot ?? null,
  }),
  plain('storybook.url', { ask: 'Storybook URL', fallback: fixed('http://localhost:6006') }),
  .../** @type {const} */ (['configDir', 'staticDir']).map((k) =>
    plain(`storybook.${k}`, {
      ask: k === 'configDir' ? 'Storybook config folder' : 'Built Storybook folder',
      fallback: (c) => c.detected.storybook?.[k] ?? null,
      detect: (c) => c.detected.storybook?.[k] ?? null,
      read: pathOrNone(`storybook.${k}`),
    })
  ),
  plain('store.layout', {
    ask: 'Store layout',
    choices: options(['package', 'colocated']),
    fallback: fixed('package'),
    read: oneOf('store.layout', ['package', 'colocated']),
  }),
  plain('modes', {
    ask: 'Theme modes',
    fallback: (c) => c.detected.modes ?? BUILT_IN_MODES,
    detect: (c) => c.detected.modes ?? null,
    read: readModes,
    follows: (v, c) => (keepsDefault(c, v) ? [] : ['defaultMode']),
    enterOk: (v, c) => keepsDefault(c, v),
  }),
  {
    key: 'defaultMode',
    ask: 'The default mode',
    choices: (c) => modeChoices(c),
    // a default mode the modes no longer have is not a setting; with no modes in the config (they
    // come from the workspace) it is shown as it is until this run changes the modes
    current: (c) => {
      const d = c.config.defaultMode;
      if (typeof d !== 'string') return undefined;
      return d in modesOf(c) || (c.config.modes == null && !c.changed.has('modes')) ? d : undefined;
    },
    fallback: (c) => Object.keys(modesOf(c))[0],
    // an answered set of modes that drops the configured default mode
    needed: (c) => c.explicit.has('modes') && c.config.defaultMode != null,
    read: (raw, c) => oneOf('defaultMode', modeChoices(c))(raw),
    // the first mode is the default mode with no key
    ops: (v, c) =>
      v === Object.keys(modesOf(c))[0] ? [remove('defaultMode')] : [set('defaultMode', v)],
  },
  plain('a11y', {
    ask: 'Accessibility checks',
    fallback: fixed(true),
    personOnly: offIsPersonOnly('a11y'),
    read: yesNo('a11y'),
  }),
  plain('text', {
    ask: 'Text capture',
    // an object (text.ignore, …) is on
    current: (c) => {
      const t = c.config.text;
      return t == null ? undefined : t !== false && t !== 'off';
    },
    fallback: fixed(true),
    // with it off, renders write no text record: check's text labels go, and what pxsig-core
    // reads from records (the elements of a change, the layout at a width) has nothing to read
    personOnly: offIsPersonOnly('text', (c) => c.config.text !== false && c.config.text !== 'off'),
    read: yesNo('text'),
  }),
  plain('react.compiler', {
    ask: 'React compiler analysis',
    choices: options(['auto', 'babel', 'oxc', 'off']),
    // `react: false | "off" | true` sets every React feature, the compiler included
    current: (c) => {
      const v = getPath(c.config, 'react.compiler');
      if (reactOff(c) || v === false) return 'off';
      if (v === true || (v == null && c.config.react === true)) return 'auto';
      return v ?? undefined;
    },
    fallback: fixed('auto'),
    detect: (c) => c.detected.reactCompiler ?? null,
    read: oneOf('react.compiler', ['auto', 'babel', 'oxc', 'off']),
    // under `react: false | "off" | true`, removing the compiler's setting removes that one
    removes: (c) => [isObject(c.config.react) ? 'react.compiler' : 'react'],
  }),
  plain('capture.widths', {
    ask: 'Breakpoint widths',
    fallback: (c) => c.detected.widths?.suggestion ?? [],
    detect: (c) => c.detected.widths?.candidates ?? [],
    read: (raw) => readWidths('capture.widths', raw),
    ops: widthOps('capture.widths'),
    follows: (_v, c) => (has(c, 'responsive.defaultWidth') ? ['responsive.defaultWidth'] : []),
    // detected widths must hold the width the config shows first
    enterOk: (v, c) => {
      const dw = getPath(c.config, 'responsive.defaultWidth');
      return dw == null || (Array.isArray(v) && v.includes(dw));
    },
  }),
  {
    key: 'responsive.defaultWidth',
    ask: 'Widths in review: mobile first or desktop first?',
    choices: options(['mobile', 'desktop', 'keep']),
    when: hasWidths,
    // what the config shows first now (its defaultWidth, else its first width); none for answered
    // widths, or for widths Enter wrote with no defaultWidth to keep
    current: (c) => {
      const w = widthsOf(c);
      const dw = getPath(c.config, 'responsive.defaultWidth');
      if (!w.length || c.explicit.has('capture.widths')) return undefined;
      // a null defaultWidth is set: the first width shows first
      if (c.changed.has('capture.widths') && !has(c, 'responsive.defaultWidth')) return undefined;
      const first = dw ?? w[0];
      return first === Math.min(...w) ? 'mobile' : first === Math.max(...w) ? 'desktop' : 'keep';
    },
    fallback: fixed('desktop'),
    // answered widths, or widths Enter wrote on a config with no defaultWidth
    needed: (c) =>
      c.explicit.has('capture.widths') ||
      (c.changed.has('capture.widths') && !has(c, 'responsive.defaultWidth')),
    read: oneOf('responsive.defaultWidth', ['mobile', 'desktop', 'keep']),
    // new widths are put in that order; a config's own list keeps its order
    ops: (v, c) => {
      if (v === 'keep') return [];
      const asc = [...widthsOf(c)].sort((a, b) => a - b);
      const ordered = v === 'mobile' ? asc : asc.reverse();
      const shows = getPath(c.config, 'responsive.defaultWidth') ?? widthsOf(c)[0];
      // one width is both ends: what it shows first already
      if (!c.changed.has('capture.widths') && shows === ordered[0]) return [];
      return [
        ...(c.changed.has('capture.widths') ? [set('capture.widths', ordered)] : []),
        set('responsive.defaultWidth', ordered[0]),
      ];
    },
  },
  plain('responsive.reviewEveryWidth', {
    ask: 'Review every changed width before approving?',
    when: hasWidths,
    fallback: fixed(false),
    personOnly: {
      when: 'turning it off when the config has it on',
      now: (c) => getPath(c.config, 'responsive.reviewEveryWidth') === true,
      refuse: (v, c) => v === false && getPath(c.config, 'responsive.reviewEveryWidth') === true,
    },
    read: yesNo('responsive.reviewEveryWidth'),
  }),
  plain('suites.responsive.modes', {
    ask: 'Responsive suite themes: default only or all?',
    choices: options(['default', 'all']),
    when: hasWidths,
    fallback: fixed('default'),
    // a config's own list of modes reads as itself
    read: (raw) =>
      Array.isArray(raw)
        ? raw.map(String)
        : oneOf('suites.responsive.modes', ['default', 'all'])(raw),
    // "all" or a list on no suite makes the width suite; a configured suite keeps its widths
    ops: (v, c) =>
      v === 'default'
        ? [remove('suites.responsive.modes')]
        : [
            ...(getPath(c.config, 'suites.responsive')
              ? []
              : [set('suites.responsive.widths', true)]),
            set('suites.responsive.modes', v),
          ],
  }),
  plain('responsive.sweep.hints', {
    ask: 'Breakpoint sweep hints',
    fallback: (c) =>
      (c.detected.widths?.candidates ?? [])
        .filter((w) => w.sources.some((s) => s.kind !== 'storybook-viewport'))
        .map((w) => w.width)
        .filter((w) => w >= WIDTH_MIN && w <= WIDTH_MAX),
    detect: (c) => c.detected.widths?.candidates ?? [],
    read: (raw) => readWidths('responsive.sweep.hints', raw),
    ops: widthOps('responsive.sweep.hints'),
  }),
  plain('perf.probe', {
    ask: 'Performance probe',
    current: probeCurrent,
    fallback: fixed(true),
    personOnly: probeOffIsPersonOnly,
    read: yesNo('perf.probe'),
    // `react.renders` is the probe's older name, and its false keeps the probe off: yes removes it
    ops: (v, c) => [
      set('perf.probe', v),
      ...(v === true && getPath(c.config, 'react.renders') === false
        ? [remove('react.renders')]
        : []),
    ],
    // with React off this run, yes asks the next question, which turns React on
    follows: (v, c) => (v === true && offIn(c.next) ? ['react'] : []),
  }),
  {
    key: 'react',
    ask: 'perf.probe needs React analysis, which is off. Turn it on?',
    // a yes to the probe, written this run, under React off
    when: (c) =>
      c.changed.has('perf.probe') && getPath(c.next, 'perf.probe') === true && offIn(c.next),
    // no answer is the config's: Enter writes the default, no
    current: () => undefined,
    fallback: fixed(false),
    needed: () => true,
    // null is no answer here: removing `react: false` would turn React on without the question
    keep: true,
    personOnly: {
      when: 'turning React analysis on',
      now: () => true,
      refuse: (v) => v === true,
    },
    read: yesNo('react'),
    // `react: true` is every React feature on; no takes back the probe's yes (under React off
    // there is no react.renders for that yes to have removed)
    ops: (v, c) => {
      const was = getPath(c.config, 'perf.probe');
      if (v === true) return [set('react', true)];
      return [was === undefined ? remove('perf.probe') : set('perf.probe', was)];
    },
  },
  plain('perf.samples', {
    ask: 'Extra perf samples per capture',
    fallback: fixed(0),
    read: (raw) => {
      const n = Number(typeof raw === 'string' ? raw.trim() : raw);
      if (!Number.isInteger(n) || n < 0 || n > 5) throw bad('perf.samples', 'must be 0 to 5');
      return n;
    },
  }),
  plain('perf.gate', {
    ask: 'Perf gate per environment',
    choices: options(PERF_LEVELS),
    current: (c) => (getPath(c.config, 'perf.gate') === undefined ? undefined : gateOf(c)),
    fallback: fixed(PERF_GATE_DEFAULT),
    personOnly: {
      when: 'setting an environment lower than its current level (the config, else the default)',
      now: () => true,
      refuse: (v, c) => {
        const was = gateOf(c);
        const now = isObject(v) ? v : {};
        const rank = (/** @type {unknown} */ l) => PERF_LEVELS.findIndex((x) => x === l);
        return PERF_ENVS.some((e) => rank(now[e]) < rank(was[e]));
      },
    },
    read: (raw, c) => readPerfGate(raw, gateOf(c)),
  }),
  plain('approvals.byStory', {
    ask: "Approve a story's entries together",
    fallback: fixed(false),
    personOnly: {
      when: 'any answer other than the current one',
      now: () => true,
      refuse: (v, c) => v !== (getPath(c.config, 'approvals.byStory') ?? false),
    },
    read: yesNo('approvals.byStory'),
  }),
  plain('enforcement.gates', {
    ask: 'Gates on warn while adopting',
    choices: options(GATES),
    current: (c) => (c.config.enforcement == null ? undefined : warnedGates(c)),
    fallback: fixed([]),
    personOnly: {
      when: 'a gate the config does not already have on warn (only the committed config, or a person, lowers a gate)',
      now: () => true,
      refuse: (v, c) => Array.isArray(v) && v.some((g) => !warnedGates(c).includes(String(g))),
    },
    read: (raw) => {
      const gates = list(raw);
      if (!gates) throw bad('enforcement.gates', 'must be a list of gates, or none', GATES);
      const picked = gates.map((g) => oneOf('enforcement.gates', GATES)(g));
      return GATES.filter((g) => picked.includes(g));
    },
    // the answered gates on warn, a warned gate left off back to enforce, any other entry kept
    ops: (v, c) => {
      const now = /** @type {string[]} */ (v);
      const was = warnedGates(c);
      const had = getPath(c.config, 'enforcement.gates');
      /** @type {Config} */
      const gates = { ...(isObject(had) ? had : {}) };
      for (const g of GATES)
        if (now.includes(g)) gates[g] = 'warn';
        else if (was.includes(g)) gates[g] = 'enforce';
      return [set('enforcement.gates', gates)];
    },
  }),
  {
    key: 'assistant',
    ask: 'Set up the coding assistant now?',
    action: 'setup-assistant',
    current: () => undefined,
    fallback: fixed(false),
    read: yesNo('assistant'),
    ops: () => [],
    removes: () => [],
  },
];
