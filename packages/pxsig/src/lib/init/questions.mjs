/**
 * init/questions.mjs — the questions `pxsig init` asks, in order (design §3.12), as data: each
 * one's config key, its wording, its default, what was detected for it, whether only a person may
 * give it a non-default answer, how an answer is read and checked, and the config patch it makes.
 *
 * Pure: no file is read, nothing is written, nothing is asked. The caller passes the current config,
 * the folder's name, what was detected (lib/init/detect-widths.mjs, detectStorybook, …) and the
 * answers; it gets back the plan (what to ask, for a person or an agent) or the patch to write.
 *
 * A person's Enter (an empty answer) keeps the default. An agent (the caller says so, from
 * lib/agents.mjs) never makes a person-only decision: such an answer is refused for its key, with
 * the command a person runs instead, and the default is kept.
 *
 * A patch leaves out an answer equal to the built-in default for a key the config does not have,
 * so a config stays as short as `pxsig init` writes it today.
 */
import {
  PERF_ENVS,
  PERF_LEVELS,
  WIDTH_MAX,
  WIDTH_MIN,
  at,
  bad,
  getPath,
  isObject,
  list,
  mergePatch,
  oneOf,
  pathOrNone,
  readModes,
  readPerfGate,
  readWidths,
  text,
  yesNo,
} from './answer-readers.mjs';

export { getPath, mergePatch, PERF_LEVELS };

/**
 * @typedef {Record<string, unknown>} Config
 * @typedef {{ width: number, sources: { kind: string }[] }} WidthCandidate
 * @typedef {{
 *   srcRoot?: string | null,
 *   storybook?: { configDir?: string | null, staticDir?: string | null },
 *   modes?: Record<string, { globals?: string, colorScheme?: string }> | null,
 *   reactCompiler?: string | null,
 *   widths?: { candidates: WidthCandidate[], suggestion: number[] } | null,
 * }} Detected
 * @typedef {{ config: Config, dirName: string, detected: Detected, values: Record<string, unknown> }} Ctx
 * @typedef {{
 *   key: string,
 *   ask: string,
 *   choices?: unknown[],
 *   action?: string,
 *   default: (c: Ctx) => unknown,
 *   builtIn?: (c: Ctx) => unknown,
 *   detect?: (c: Ctx) => unknown,
 *   when?: (c: Ctx) => boolean,
 *   isSet?: (c: Ctx) => boolean,
 *   personOnly?: { when: string, now: (c: Ctx) => boolean, refuse: (v: unknown, c: Ctx) => boolean },
 *   read: (raw: unknown, c: Ctx) => unknown,
 *   patch?: (v: unknown, c: Ctx) => Config | null,
 * }} Question
 */

const PERF_GATE_DEFAULT = { default: 'report', ci: 'warn', container: 'warn' };
const GATES = ['visual', 'a11y', 'verify', 'env', 'doctor', 'stale'];
const BUILT_IN_MODES = { default: { globals: '', colorScheme: 'light' } };

/** perf.gate as the config sets it, over the defaults. @param {Ctx} c */
function gateOf(c) {
  const set = getPath(c.config, 'perf.gate');
  return { ...PERF_GATE_DEFAULT, ...(isObject(set) ? set : {}) };
}

/** Whether the config turns every React feature off. @param {Ctx} c */
const reactOff = (c) => c.config.react === false || c.config.react === 'off';

/** The gates the config has on warn. @param {Ctx} c */
function warnedGates(c) {
  const g = getPath(c.config, 'enforcement.gates');
  return isObject(g) ? GATES.filter((k) => g[k] === 'warn') : [];
}

/**
 * Turning a check off is a person's decision (it loosens the check, as lowering a gate does).
 * @param {string} key
 */
function offIsPersonOnly(key) {
  const on = (/** @type {Ctx} */ c) => getPath(c.config, key) !== false;
  return {
    when: 'turning it off',
    now: on,
    refuse: (/** @type {unknown} */ v, /** @type {Ctx} */ c) => v === false && on(c),
  };
}

/** Whether this run's widths are not the config's own list. @param {Ctx} c */
const newWidths = (c) => {
  const set = getPath(c.config, 'capture.widths');
  return !Array.isArray(set) || !same(widthsOf(c), set);
};

/** The widths this run ends with: answered now, else the config's. @param {Ctx} c */
const widthsOf = (c) =>
  /** @type {number[]} */ (c.values['capture.widths'] ?? getPath(c.config, 'capture.widths') ?? []);
const hasWidths = (/** @type {Ctx} */ c) => widthsOf(c).length > 0;
/** The config's value at the key, else this. @param {string} key @param {unknown} dflt */
const current = (key, dflt) => (/** @type {Ctx} */ c) => getPath(c.config, key) ?? dflt;
/** @param {string} key */
const simple = (key) => (/** @type {unknown} */ v) => at(key, v);

/** @type {Question[]} */
export const QUESTIONS = [
  {
    key: 'name',
    ask: 'Project name',
    default: (c) => c.config.name ?? c.dirName,
    builtIn: (c) => c.dirName,
    read: text('name'),
    patch: simple('name'),
  },
  {
    key: 'label',
    ask: 'Title in the dashboard',
    default: (c) => c.config.label ?? c.values.name ?? c.dirName,
    builtIn: (c) => c.values.name ?? c.dirName,
    read: text('label', { max: 60 }),
    patch: simple('label'),
  },
  {
    key: 'srcRoot',
    ask: 'Stories folder',
    default: (c) => c.config.srcRoot ?? c.detected.srcRoot ?? 'src',
    detect: (c) => c.detected.srcRoot ?? null,
    read: text('srcRoot'),
    patch: simple('srcRoot'),
  },
  {
    key: 'storybook.url',
    ask: 'Storybook URL',
    default: current('storybook.url', 'http://localhost:6006'),
    builtIn: () => 'http://localhost:6006',
    read: text('storybook.url'),
    patch: simple('storybook.url'),
  },
  .../** @type {const} */ (['configDir', 'staticDir']).map((k) => ({
    key: `storybook.${k}`,
    ask: k === 'configDir' ? 'Storybook config folder' : 'Built Storybook folder',
    default: (/** @type {Ctx} */ c) =>
      getPath(c.config, `storybook.${k}`) ?? c.detected.storybook?.[k] ?? null,
    builtIn: () => null,
    detect: (/** @type {Ctx} */ c) => c.detected.storybook?.[k] ?? null,
    read: pathOrNone(`storybook.${k}`),
    patch: simple(`storybook.${k}`),
  })),
  {
    key: 'store.layout',
    ask: 'Store layout',
    choices: ['package', 'colocated'],
    default: current('store.layout', 'package'),
    builtIn: () => 'package',
    read: oneOf('store.layout', ['package', 'colocated']),
    patch: simple('store.layout'),
  },
  {
    key: 'modes',
    ask: 'Theme modes',
    default: (c) => c.config.modes ?? c.detected.modes ?? BUILT_IN_MODES,
    builtIn: () => BUILT_IN_MODES,
    detect: (c) => c.detected.modes ?? null,
    read: readModes,
    patch: simple('modes'),
  },
  {
    key: 'defaultMode',
    ask: 'The default mode',
    default: (c) => c.config.defaultMode ?? Object.keys(modesOf(c))[0],
    builtIn: (c) => Object.keys(modesOf(c))[0],
    read: (raw, c) => oneOf('defaultMode', Object.keys(modesOf(c)))(raw),
    patch: simple('defaultMode'),
  },
  {
    key: 'a11y',
    ask: 'Accessibility checks',
    default: current('a11y', true),
    builtIn: () => true,
    personOnly: offIsPersonOnly('a11y'),
    read: yesNo('a11y'),
    patch: simple('a11y'),
  },
  {
    key: 'text',
    ask: 'Text capture',
    default: (c) =>
      c.config.text == null ? true : c.config.text !== false && c.config.text !== 'off',
    builtIn: () => true,
    isSet: (c) => c.config.text != null,
    read: yesNo('text'),
    // yes keeps a config's text object (text.ignore, …) as it is
    // and no keeps "off", which already means it
    patch: (v, c) =>
      (v === true && isObject(c.config.text)) || (v === false && c.config.text === 'off')
        ? null
        : at('text', v),
  },
  {
    key: 'react.compiler',
    ask: 'React compiler analysis',
    choices: ['auto', 'babel', 'oxc', 'off'],
    // `react: false | "off" | true` sets every React feature, the compiler included
    default: (c) => (reactOff(c) ? 'off' : (getPath(c.config, 'react.compiler') ?? 'auto')),
    builtIn: () => 'auto',
    isSet: (c) =>
      getPath(c.config, 'react.compiler') !== undefined ||
      (c.config.react != null && !isObject(c.config.react)),
    detect: (c) => c.detected.reactCompiler ?? null,
    read: oneOf('react.compiler', ['auto', 'babel', 'oxc', 'off']),
    patch: (v, c) => (v === 'off' && reactOff(c) ? null : at('react.compiler', v)),
  },
  {
    key: 'capture.widths',
    ask: 'Breakpoint widths',
    default: (c) => getPath(c.config, 'capture.widths') ?? c.detected.widths?.suggestion ?? [],
    builtIn: () => [],
    detect: (c) => c.detected.widths?.candidates ?? [],
    read: (raw) => readWidths('capture.widths', raw),
    patch: simple('capture.widths'),
  },
  {
    key: 'responsive.defaultWidth',
    ask: 'Widths in review: mobile first or desktop first?',
    choices: ['mobile', 'desktop', 'keep'],
    when: hasWidths,
    // New widths: desktop first. A config's own widths: what it shows first now (its
    // defaultWidth, else its first width), and "keep" when that is neither end.
    default: (c) => {
      if (newWidths(c)) return 'desktop';
      const w = widthsOf(c);
      const first = getPath(c.config, 'responsive.defaultWidth') ?? w[0];
      return first === Math.min(...w) ? 'mobile' : first === Math.max(...w) ? 'desktop' : 'keep';
    },
    read: oneOf('responsive.defaultWidth', ['mobile', 'desktop', 'keep']),
    // New widths are put in that order; a config's own list keeps its order, and only a
    // defaultWidth different from the one it shows first now is written.
    patch: (v, c) => {
      if (v === 'keep') return null;
      const w = widthsOf(c);
      const asc = [...w].sort((a, b) => a - b);
      const ordered = v === 'mobile' ? asc : asc.reverse();
      if (newWidths(c))
        return mergePatch(at('capture.widths', ordered), at('responsive.defaultWidth', ordered[0]));
      const first = getPath(c.config, 'responsive.defaultWidth') ?? w[0];
      return first === ordered[0] ? null : at('responsive.defaultWidth', ordered[0]);
    },
  },
  {
    key: 'responsive.reviewEveryWidth',
    ask: 'Review every changed width before approving?',
    when: hasWidths,
    default: current('responsive.reviewEveryWidth', false),
    builtIn: () => false,
    personOnly: {
      when: 'turning it off when the config has it on',
      now: (c) => getPath(c.config, 'responsive.reviewEveryWidth') === true,
      refuse: (v, c) => v === false && getPath(c.config, 'responsive.reviewEveryWidth') === true,
    },
    read: yesNo('responsive.reviewEveryWidth'),
    patch: simple('responsive.reviewEveryWidth'),
  },
  {
    key: 'suites.responsive.modes',
    ask: 'Responsive suite themes: default only or all?',
    choices: ['default', 'all'],
    when: hasWidths,
    // an explicit list in the config is shown, and kept, as it is
    default: (c) => getPath(c.config, 'suites.responsive.modes') ?? 'default',
    builtIn: () => 'default',
    read: oneOf('suites.responsive.modes', ['default', 'all']),
    // "default" is the suite with no modes key: the default mode only.
    // "all" leaves a configured suite's widths as they are
    patch: (v, c) =>
      v !== 'all'
        ? null
        : getPath(c.config, 'suites.responsive')
          ? at('suites.responsive.modes', 'all')
          : at('suites.responsive', { widths: true, modes: 'all' }),
  },
  {
    key: 'responsive.sweep.hints',
    ask: 'Breakpoint sweep hints',
    default: (c) =>
      getPath(c.config, 'responsive.sweep.hints') ??
      (c.detected.widths?.candidates ?? [])
        .filter((w) => w.sources.some((s) => s.kind !== 'storybook-viewport'))
        .map((w) => w.width)
        .filter((w) => w >= WIDTH_MIN && w <= WIDTH_MAX),
    builtIn: () => [],
    detect: (c) => c.detected.widths?.candidates ?? [],
    read: (raw) => readWidths('responsive.sweep.hints', raw),
    patch: simple('responsive.sweep.hints'),
  },
  {
    key: 'perf.probe',
    ask: 'Performance probe',
    default: current('perf.probe', true),
    builtIn: () => true,
    personOnly: offIsPersonOnly('perf.probe'),
    read: yesNo('perf.probe'),
    patch: simple('perf.probe'),
  },
  {
    key: 'perf.samples',
    ask: 'Extra perf samples per capture',
    default: current('perf.samples', 0),
    builtIn: () => 0,
    read: (raw) => {
      const n = Number(typeof raw === 'string' ? raw.trim() : raw);
      if (!Number.isInteger(n) || n < 0 || n > 5) throw bad('perf.samples', 'must be 0 to 5');
      return n;
    },
    patch: simple('perf.samples'),
  },
  {
    key: 'perf.gate',
    ask: 'Perf gate per environment',
    choices: [...PERF_LEVELS],
    default: gateOf,
    builtIn: () => PERF_GATE_DEFAULT,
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
    patch: simple('perf.gate'),
  },
  {
    key: 'approvals.byStory',
    ask: "Approve a story's entries together",
    default: current('approvals.byStory', false),
    builtIn: () => false,
    personOnly: {
      when: 'any answer other than the current one',
      now: () => true,
      refuse: (v, c) => v !== (getPath(c.config, 'approvals.byStory') ?? false),
    },
    read: yesNo('approvals.byStory'),
    patch: simple('approvals.byStory'),
  },
  {
    key: 'enforcement.gates',
    ask: 'Gates on warn while adopting',
    choices: GATES,
    default: warnedGates,
    builtIn: () => [],
    isSet: (c) => c.config.enforcement != null,
    personOnly: {
      when: 'a gate the config does not already have on warn (only the committed config, or a person, lowers a gate)',
      now: () => true,
      refuse: (v, c) =>
        Array.isArray(v) && v.some((g) => !warnedGates(c).includes(/** @type {string} */ (g))),
    },
    read: (raw) => {
      const gates = list(raw);
      if (!gates) throw bad('enforcement.gates', 'must be a list of gates, or none', GATES);
      return [...new Set(gates.map((g) => String(oneOf('enforcement.gates', GATES)(g))))];
    },
    // a gate taken off the list goes back to enforce; a gate on neither list is not touched
    patch: (v, c) => {
      const now = /** @type {string[]} */ (v);
      const was = warnedGates(c);
      if (same(now, was)) return null;
      return at(
        'enforcement.gates',
        Object.fromEntries(
          GATES.filter((g) => now.includes(g) || was.includes(g)).map((g) => [
            g,
            now.includes(g) ? 'warn' : 'enforce',
          ])
        )
      );
    },
  },
  {
    key: 'assistant',
    ask: 'Set up the coding assistant now?',
    action: 'setup-assistant',
    default: () => false,
    isSet: () => false,
    read: yesNo('assistant'),
  },
];

/** The modes this run ends with. @param {Ctx} c */
function modesOf(c) {
  return (
    /** @type {Record<string, unknown>} */ (
      c.values.modes ?? c.config.modes ?? c.detected.modes ?? BUILT_IN_MODES
    )
  );
}

const byKey = new Map(QUESTIONS.map((q) => [q.key, q]));

/**
 * The question asked for a key, or a SetupError naming the keys there are.
 * @param {string} key
 */
export function question(key) {
  const q = byKey.get(key);
  if (!q) throw bad(key, 'is not an init question', [...byKey.keys()]);
  return q;
}

/** @param {Question} q @param {Ctx} c */
const isSet = (q, c) => (q.isSet ? q.isSet(c) : getPath(c.config, q.key) !== undefined);

/**
 * @param {{ config?: Config, dirName: string, detected?: Detected }} input
 * @returns {Ctx}
 */
const ctxOf = ({ config = {}, dirName, detected = {} }) => ({
  config,
  dirName,
  detected,
  values: {},
});

/**
 * Read and check one answer. Empty text and undefined keep the default.
 * @param {Question} q
 * @param {unknown} raw
 * @param {Ctx} c
 */
function readAnswer(q, raw, c) {
  if (raw === undefined || (typeof raw === 'string' && raw.trim() === '')) return q.default(c);
  return q.read(raw, c);
}

/**
 * The plan: every question in order, with its default (from the config and what was detected),
 * what was detected, its choices, and whether only a person may answer it now. Questions that
 * depend on earlier answers are listed with the defaults' answers. Nothing is written.
 * @param {{ config?: Config, dirName: string, detected?: Detected }} input
 */
export function plan(input) {
  const c = ctxOf(input);
  const questions = [];
  for (const q of QUESTIONS) {
    const value = readAnswer(q, undefined, c);
    c.values[q.key] = value;
    const detected = q.detect?.(c);
    questions.push({
      key: q.key,
      ask: q.ask,
      default: value,
      ...(detected != null ? { detected } : {}),
      ...(q.choices ? { choices: q.choices } : {}),
      personOnly: q.personOnly?.now(c) ?? false,
      ...(q.personOnly ? { personOnlyWhen: q.personOnly.when } : {}),
      set: isSet(q, c),
      ...(q.when && !q.when(c) ? { applies: false } : {}),
      ...(q.action ? { action: q.action } : {}),
    });
  }
  return { questions };
}

/**
 * The config patch for a set of answers (key → typed text or JSON value; a key left out keeps its
 * default). `onlyMissing` skips the keys the config already has, as init does on an existing config.
 * `agent`: a person-only answer is refused, with the command a person runs, and the default kept.
 * A bad answer, or an answer to a key that is not a question, is a SetupError.
 * @param {{ config?: Config, dirName: string, detected?: Detected, answers?: Record<string, unknown>, agent?: boolean, onlyMissing?: boolean }} input
 */
export function resolveAnswers({ answers = {}, agent = false, onlyMissing = false, ...input }) {
  for (const k of Object.keys(answers)) question(k);
  const c = ctxOf(input);
  // An agent only adds the keys a config does not have: it never changes or drops one.
  const agentOnExisting = agent && Object.keys(c.config).length > 0;
  if (agentOnExisting) onlyMissing = true;
  /** @type {Config} */
  let patch = {};
  /** @type {{ key: string, value: unknown, say: string }[]} */
  const refused = [];
  /** @type {string[]} */
  const actions = [];
  /** @type {string[]} */
  const asked = [];
  for (const q of QUESTIONS) {
    if (q.when && !q.when(c)) continue;
    if (onlyMissing && isSet(q, c)) {
      // an empty answer, or one equal to the config's, changes nothing and is not refused
      const raw = answers[q.key];
      if (agentOnExisting && raw !== undefined) {
        const value = readAnswer(q, raw, c);
        if (!same(value, q.default(c)))
          refused.push({
            key: q.key,
            value,
            say: `the config already sets ${q.key}: ask your user to run: pxsig init --set ${q.key}=${shown(value)} in a terminal`,
          });
      }
      continue;
    }
    asked.push(q.key);
    let value = readAnswer(q, answers[q.key], c);
    if (agent && q.personOnly?.refuse(value, c)) {
      refused.push({
        key: q.key,
        value,
        say: `ask your user to run: pxsig init --set ${q.key}=${shown(value)} in a terminal`,
      });
      value = readAnswer(q, undefined, c);
    }
    c.values[q.key] = value;
    if (q.action) {
      if (value === true) actions.push(q.action);
      continue;
    }
    if (!isSet(q, c) && q.builtIn && same(value, q.builtIn(c))) continue;
    // a key the config already holds with this value needs no patch
    if (isSet(q, c) && same(value, getPath(c.config, q.key))) continue;
    const p = q.patch?.(value, c);
    if (p) patch = mergePatch(patch, p);
  }
  return { patch, values: c.values, asked, refused, actions };
}

/**
 * An answer as `--set` takes it.
 * @param {unknown} v
 * @returns {string}
 */
function shown(v) {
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
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
