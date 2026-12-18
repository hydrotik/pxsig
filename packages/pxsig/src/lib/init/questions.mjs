/**
 * init/questions.mjs — what `pxsig init` asks (lib/init/question-table.mjs) and what the answers
 * write, as a list of operations on config keys: `{ op: 'set', key, value }` replaces the value at
 * that key whole (never a deep merge) and `{ op: 'remove', key }` takes the key out. `applyOps` is
 * the one place they are applied.
 *
 * The rules every question shares:
 * - Enter (no answer, or empty text) on a key the config has: no operation. On a key it does not
 *   have, Enter accepts the default shown (what was detected, else the built-in) and writes it,
 *   unless it is the built-in default. A question an earlier answer made necessary (`needed`)
 *   takes its default too: new widths get their order, new modes a default mode among them.
 * - An answer equal to the config's current setting: no operation.
 * - A person's answer: the operations that set (or remove) exactly that setting.
 * - An agent's answer: the same operations, only when every key they touch is absent from the
 *   config; otherwise refused with the reason. An answer only a person may give (a question's
 *   `personOnly`) is refused too. A refusal names what a person does instead.
 * - A removal (the JSON answer null) takes the question's keys out of the config, except on a
 *   question with `keep` (the React follow-up), where null is a bad answer.
 *
 * Pure: nothing is read, written or asked here. The caller passes the config, the folder's name,
 * what was detected and the answers.
 */
import { bad, getPath, isObject, same, shown } from './answer-readers.mjs';
import { QUESTIONS } from './question-table.mjs';

export { getPath, QUESTIONS };

/**
 * @typedef {import('./question-table.mjs').Config} Config
 * @typedef {import('./question-table.mjs').Op} Op
 * @typedef {import('./question-table.mjs').Ctx} Ctx
 * @typedef {import('./question-table.mjs').Detected} Detected
 * @typedef {import('./question-table.mjs').Question} Question
 * @typedef {{ config?: Config, dirName: string, detected?: Detected, skip?: string[], undecided?: string[] }} Input
 *   `skip`: keys not asked at all (settings this version of pxsig does not read yet).
 *   `undecided`: keys only an answer writes: Enter on them writes nothing, so nothing that follows
 *   from them either (init with nobody asked leaves the widths to a person, R12).
 */

/** A removal: the JSON answer null (a read answer can itself be null: a path set to none). */
const REMOVE = Symbol('remove');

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

/**
 * The config with the operations applied, in order. A set replaces the value at its key (a
 * parent that is not an object becomes one); a remove takes the key out, and any parent it
 * leaves empty. Neither input is changed.
 * @param {Config} config
 * @param {Op[]} ops
 * @returns {Config}
 */
export function applyOps(config, ops) {
  /** @type {Config} */
  const out = structuredClone(config);
  for (const o of ops) {
    const path = o.key.split('.');
    const last = /** @type {string} */ (path.pop());
    /** @type {Config[]} */
    const chain = [out];
    for (const k of path) {
      const parent = chain[chain.length - 1];
      if (!isObject(parent[k])) {
        if (o.op === 'remove') break;
        parent[k] = {};
      }
      chain.push(/** @type {Config} */ (parent[k]));
    }
    if (o.op === 'set') {
      chain[chain.length - 1][last] = structuredClone(o.value);
      continue;
    }
    if (chain.length !== path.length + 1) continue;
    delete chain[chain.length - 1][last];
    for (let i = path.length - 1; i >= 0 && !Object.keys(chain[i + 1]).length; i--)
      delete chain[i][path[i]];
  }
  return out;
}

/**
 * Whether the config holds the key, or a value at a parent of it that a set would replace.
 * @param {Config} config
 * @param {string} key
 */
export function occupied(config, key) {
  /** @type {unknown} */
  let o = config;
  for (const k of key.split('.')) {
    if (!isObject(o)) return o !== undefined;
    o = o[k];
  }
  return o !== undefined;
}

/** @param {Input} input @returns {Ctx} */
const ctxOf = ({ config = {}, dirName, detected = {} }) => ({
  config,
  next: config,
  changed: new Set(),
  explicit: new Set(),
  dirName,
  detected,
});

/**
 * The operations an answer makes; a removal only of keys the config has, or this run wrote (a
 * follow-up taking back an earlier answer).
 * @param {Question} q
 * @param {unknown} v
 * @param {Ctx} c
 * @returns {Op[]}
 */
function opsOf(q, v, c) {
  /** @type {Op[]} */
  const ops =
    v === REMOVE
      ? (q.removes?.(c) ?? [q.key]).map((key) => ({ op: 'remove', key }))
      : q.ops
        ? q.ops(v, c)
        : [{ op: 'set', key: q.key, value: v }];
  return ops.filter((o) => o.op === 'set' || getPath(c.next, o.key) !== undefined);
}

/** @param {Ctx} c @param {Op[]} ops */
function advance(c, ops) {
  c.next = applyOps(c.next, ops);
  for (const o of ops) c.changed.add(o.key);
}

/**
 * The plan: every question in order, with the default shown (the config's setting, else what was
 * detected, else the built-in), what was detected, the choices, whether an agent's answer to it
 * may be person-only now, and whether the config sets it. Later questions are planned after the
 * earlier answers (`answers`, as resolveAnswers takes them; Enter on the rest accepts their
 * defaults). Nothing is written.
 * @param {Input & { answers?: Record<string, unknown> }} input
 */
export function plan({ answers = {}, ...input }) {
  /** @type {{ key: string, ask: string, default: unknown, detected?: unknown, choices?: unknown[], personOnly: boolean, personOnlyWhen?: string, set: boolean, applies?: false, action?: string }[]} */
  const questions = [];
  walk(input, answers, false, false, (q, c, current, shown, applies) => {
    const detected = q.detect?.(c);
    questions.push({
      key: q.key,
      ask: q.ask,
      default: shown,
      ...(detected != null ? { detected } : {}),
      ...(q.choices ? { choices: q.choices(c) } : {}),
      personOnly: q.personOnly?.now(c) ?? false,
      ...(q.personOnly ? { personOnlyWhen: q.personOnly.when } : {}),
      set: current !== undefined,
      ...(applies ? {} : { applies: false }),
      ...(q.action ? { action: q.action } : {}),
    });
  });
  return { questions };
}

/**
 * The refusal of an agent's answer, or null when the agent may give it.
 * @param {Question} q
 * @param {unknown} value
 * @param {Op[]} ops
 * @param {Ctx} c
 * @param {boolean} enter
 */
function refusal(q, value, ops, c, enter) {
  // an answer's follow-ups (Enter makes none on keys the config has: see `needed`)
  const follows = value === REMOVE || enter ? [] : (q.follows?.(value, c) ?? []);
  const held = [...ops.map((o) => o.key), ...follows].find((k) => occupied(c.config, k));
  if (!held && (value === REMOVE || !q.personOnly?.refuse(value, c))) return null;
  const how =
    value === REMOVE
      ? `ask your user to remove ${q.key} from the config`
      : `ask your user to run: pxsig init --set ${q.key}=${shown(value)} in a terminal`;
  return held ? `the config already sets ${held}: ${how}` : how;
}

/**
 * The operations for a set of answers (key → typed text, a JSON value, or null to remove, where the
 * question allows it; a key left out is Enter), by the rules above. `onlyMissing` skips the
 * questions the config already answers, as init does for a person on an existing config. Returns
 * the operations, the config they make, each question's resulting answer, the keys asked, the
 * refusals and the actions. A bad answer, or an answer to a key that is not a question, is a
 * SetupError.
 * @param {Input & { answers?: Record<string, unknown>, agent?: boolean, onlyMissing?: boolean }} input
 */
export function resolveAnswers({ answers = {}, agent = false, onlyMissing = false, ...input }) {
  for (const k of Object.keys(answers))
    if (question(k) && input.skip?.includes(k))
      throw bad(k, 'is not a setting this version of pxsig reads yet');
  return walk(input, answers, agent, onlyMissing);
}

/**
 * The questions in order, each answer applied by the rules above; `seen` sees each question first.
 * @param {Input} input
 * @param {Record<string, unknown>} answers
 * @param {boolean} agent
 * @param {boolean} onlyMissing
 * @param {(q: Question, c: Ctx, current: unknown, shown: unknown, applies: boolean) => void} [seen]
 */
function walk(input, answers, agent, onlyMissing, seen) {
  const c = ctxOf(input);
  /** @type {Op[]} */
  const ops = [];
  /** @type {Record<string, unknown>} */
  const values = {};
  /** @type {{ key: string, value: unknown, say: string }[]} */
  const refused = [];
  /** @type {string[]} */
  const actions = [];
  /** @type {string[]} */
  const asked = [];
  for (const q of QUESTIONS) {
    if (input.skip?.includes(q.key)) continue;
    const applies = q.when?.(c) ?? true;
    const current = q.current(c);
    const builtIn = () => q.fallback({ ...c, detected: {} });
    // the default shown: the config's answer, else what was detected unless Enter could not write
    // it (under a value that is not an object, or leaving a key the config has invalid), else the
    // built-in
    let kept = current === undefined ? q.fallback(c) : current;
    const under = getPath(c.config, q.key) === undefined && occupied(c.config, q.key);
    if (current === undefined && (under || (q.enterOk && !q.enterOk(kept, c)))) kept = builtIn();
    seen?.(q, c, current, kept, applies);
    if (!applies) continue;
    values[q.key] = kept;
    if (onlyMissing && current !== undefined) continue;
    asked.push(q.key);
    const raw = answers[q.key];
    const enter = raw === undefined || (typeof raw === 'string' && raw.trim() === '');
    // Enter: a key the config has stays; an absent one takes the default shown, unless that is
    // the built-in default (nothing to write) or would make a key the config has invalid
    if (enter && input.undecided?.includes(q.key)) continue;
    if (enter && !q.needed?.(c)) {
      if (current !== undefined || getPath(c.config, q.key) !== undefined) continue;
      if (same(kept, builtIn())) continue;
    }
    // null removes the key, unless the question sets `keep` (the React follow-up, whose key is
    // not the config's to remove)
    const value = enter ? kept : raw === null && !q.keep ? REMOVE : q.read(raw, c);
    if (value !== REMOVE && current !== undefined && same(value, current)) continue;
    if (q.action) {
      if (value === true) actions.push(q.action);
      values[q.key] = value;
      continue;
    }
    const mine = opsOf(q, value, c);
    // Enter never writes under a value of the config that is not an object (`storybook: "x"`)
    const blocked = (/** @type {Op} */ o) =>
      occupied(c.config, o.key) && getPath(c.config, o.key) === undefined;
    if (enter && mine.some(blocked)) continue;
    // an answer that writes nothing is never refused
    const say = agent && mine.length ? refusal(q, value, mine, c, enter) : null;
    if (say) {
      // Enter is never refused: what it would write is left as it is
      if (!enter) refused.push({ key: q.key, value: value === REMOVE ? null : value, say });
      continue;
    }
    values[q.key] = value === REMOVE ? q.fallback(c) : value;
    if (!enter && mine.length) c.explicit.add(q.key);
    ops.push(...mine);
    advance(c, mine);
  }
  // one operation per key: the last (new widths are written, then written in order); none when a
  // later one took an earlier one back, leaving the key as the config has it
  const back = (/** @type {Op} */ o) =>
    ops.filter((p) => p.key === o.key).length > 1 &&
    (o.op === 'set'
      ? same(o.value, getPath(c.config, o.key))
      : getPath(c.config, o.key) === undefined);
  const last = ops.filter((o, i) => !ops.slice(i + 1).some((p) => p.key === o.key) && !back(o));
  // the config those operations make (`c.next` still has the ones taken back)
  return { ops: last, config: applyOps(c.config, last), values, asked, refused, actions };
}
