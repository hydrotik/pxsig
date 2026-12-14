/**
 * init/session.mjs — how `pxsig init` gathers answers and turns them into a config, around the
 * question model (questions.mjs), with the terminal and the files injected:
 * - `askPerson`: one question at a time, the default in brackets, Enter keeps it; a bad answer is
 *   said and the question asked again;
 * - `setPairs`: the `--set key=value` answers an agent (or a script) gives on the command line;
 * - `unreadKeys`: the questions whose settings the config schema does not have yet, left out;
 * - `newConfig`, `changeLines`: the config a new package gets, and the changes shown.
 */
import { SetupError } from '../workspace/core.mjs';
import { isObject, shown } from './answer-readers.mjs';
import { applyOps, plan, QUESTIONS, resolveAnswers } from './questions.mjs';
/** @import { Config, Input, Op } from './questions.mjs' */

/**
 * Every `--set key=value` (or `--set=key=value`) in argv, in order, as answers; a later one for
 * the same key wins. A `--set` with no `=` is a SetupError.
 * @param {string[]} argv
 */
export function setPairs(argv) {
  /** @type {Record<string, string>} */
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    /** @type {string | undefined} */
    let pair;
    if (argv[i] === '--set') pair = argv[++i];
    else if (argv[i].startsWith('--set=')) pair = argv[i].slice(6);
    else continue;
    const eq = pair?.indexOf('=') ?? -1;
    if (!pair || eq < 1) throw new SetupError(`--set takes key=value (got ${pair ?? 'nothing'})`);
    out[pair.slice(0, eq)] = pair.slice(eq + 1);
  }
  return out;
}

/**
 * Whether a JSON schema has a key: through `properties`, and through an object schema under
 * `additionalProperties` (a named suite). A schema that only allows any other key does not count.
 * @param {Config} schema
 * @param {string} key
 */
function schemaHas(schema, key) {
  /** @type {unknown} */
  let s = schema;
  for (const k of key.split('.')) {
    if (!isObject(s)) return false;
    const props = isObject(s.properties) ? s.properties : {};
    if (k in props) s = props[k];
    else if (isObject(s.additionalProperties)) s = s.additionalProperties;
    else return false;
  }
  return true;
}

/**
 * The questions whose settings the project schema does not have yet: init leaves them out, so it
 * never writes a key pxsig does not read. An action (setting the assistant up) is no setting.
 * @param {Config} schema schema/project.json
 */
export const unreadKeys = (schema) =>
  QUESTIONS.filter((q) => !q.action && !schemaHas(schema, q.key)).map((q) => q.key);

/**
 * One question as a person sees it: the question, its choices, the default in brackets.
 * @param {ReturnType<typeof plan>['questions'][number]} q
 */
export function promptOf(q) {
  const choices = q.choices?.length ? ` (${q.choices.map(String).join(', ')})` : '';
  return `${q.ask}${choices} [${shown(q.default)}]: `;
}

/**
 * The widths detected, one line each with where they were seen, said before that question.
 * @param {unknown} detected
 * @returns {string[]}
 */
export function candidateLines(detected) {
  if (!Array.isArray(detected) || !detected.length) return [];
  /** @param {{ kind: string, count?: number, files?: number, name?: string | null, file?: string }} s */
  const where = (s) =>
    s.kind === 'storybook-viewport'
      ? `Storybook viewport${s.name ? ` ${s.name}` : ''}`
      : s.kind === 'token'
        ? `token ${s.name} in ${s.file}`
        : `${s.kind === 'media' ? '@media' : '@container'} ×${s.count} in ${s.files} file${s.files === 1 ? '' : 's'}`;
  return [
    'Breakpoints found:',
    .../** @type {{ width: number, sources: Parameters<typeof where>[0][] }[]} */ (detected).map(
      (c) => `  ${c.width}px: ${c.sources.map(where).join('; ')}`
    ),
  ];
}

/**
 * Ask a person every question still open, in order, and return the answers (the ones given
 * before, and each typed one; Enter adds none). Later questions are asked as the earlier answers
 * make them: widths bring their order, a new set of modes its default mode. On an existing
 * config (`onlyMissing`) the questions it already answers are not asked.
 * @param {{ input: Input, answers?: Record<string, unknown>, onlyMissing?: boolean, ask: (q: string) => Promise<string>, say: (line: string) => void }} opts
 */
export async function askPerson({ input, answers = {}, onlyMissing = false, ask, say }) {
  /** @type {Record<string, unknown>} */
  const given = { ...answers };
  const done = new Set(Object.keys(answers));
  for (;;) {
    const q = plan({ ...input, answers: given }).questions.find(
      (x) => x.applies !== false && !done.has(x.key) && !(onlyMissing && x.set)
    );
    if (!q) return given;
    done.add(q.key);
    for (const line of q.key === 'capture.widths' ? candidateLines(q.detected) : []) say(line);
    for (;;) {
      const raw = await ask(promptOf(q));
      if (!raw.trim()) break;
      try {
        resolveAnswers({ ...input, answers: { ...given, [q.key]: raw } });
        given[q.key] = raw;
        break;
      } catch (e) {
        if (!(e instanceof SetupError)) throw e;
        const { choices } = /** @type {SetupError & { choices?: string[] }} */ (e);
        say(`${e.message}${choices ? ` (${choices.join(', ')})` : ''}`);
      }
    }
  }
}

/**
 * The config a new package gets: version, name, label and srcRoot first (srcRoot `src` unless
 * answered), then the other settings in question order.
 * @param {Op[]} ops
 * @returns {Config}
 */
export function newConfig(ops) {
  const { name, label, srcRoot = 'src', ...rest } = applyOps({}, ops);
  return {
    version: 1,
    ...(name === undefined ? {} : { name }),
    ...(label === undefined ? {} : { label }),
    srcRoot,
    ...rest,
  };
}

/**
 * The changes, one line each: `key = value` or `key: removed`.
 * @param {Op[]} ops
 */
export const changeLines = (ops) =>
  ops.map((o) => (o.op === 'set' ? `${o.key} = ${shown(o.value)}` : `${o.key}: removed`));

/**
 * A word as a POSIX shell reads it: as it is when it holds only safe characters, else quoted.
 * @param {string} w
 */
export const shellWord = (w) =>
  /^[\w.,:/=@+%-]+$/.test(w) ? w : `'${w.replaceAll("'", `'\\''`)}'`;

/**
 * The init command that gives the same answers again, for the next steps: the folder (relative),
 * `--yes`, the answers file and each command-line answer as `--set`, then `extra` words.
 * @param {{ CMD: string, dir: string | null, yes?: boolean, answersFile?: string | null, answers?: Record<string, unknown>, extra?: string[] }} opts
 */
export function rerunCommand({
  CMD,
  dir,
  yes = false,
  answersFile = null,
  answers = {},
  extra = [],
}) {
  const words = [
    ...(dir && dir !== '.' ? [dir] : []),
    ...(yes ? ['--yes'] : []),
    ...(answersFile ? ['--answers', answersFile] : []),
    ...Object.entries(answers).flatMap(([k, v]) => ['--set', `${k}=${String(v)}`]),
    ...extra,
  ];
  return [CMD, 'init', ...words.map(shellWord)].join(' ');
}
