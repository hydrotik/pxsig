/**
 * init/detect.mjs — what `pxsig init` finds in the package before it asks, as the question model
 * (questions.mjs) takes it: the Storybook folders, the stories folder from a built Storybook's
 * index, and the breakpoint widths (detect-widths.mjs). It reads files and writes nothing, never
 * outside the package folder; every path it returns is relative to that folder. No request is made:
 * nothing here needs a running Storybook.
 */
import { join } from 'node:path';
import { detectStorybook } from '../setup.mjs';
import { readJson } from '../files.mjs';
import { detectWidths } from './detect-widths.mjs';
import { getPath } from './answer-readers.mjs';
import { projectBase, rootIn } from './walk.mjs';
/** @import { Detected } from './question-table.mjs' */

/**
 * The folder every story file is under, from the import paths of a story index
 * (`./src/button/Button.stories.tsx`): their longest common folder, relative to the package; null
 * when there are none, they share no folder, or one leaves the package.
 * @param {unknown} index a Storybook `index.json`
 * @returns {string | null}
 */
export function storiesRoot(index) {
  const entries = getPath(/** @type {Record<string, unknown>} */ (index ?? {}), 'entries');
  if (entries == null || typeof entries !== 'object') return null;
  /** @type {string[][]} */
  const dirs = [];
  for (const e of Object.values(entries)) {
    const p =
      e && typeof e === 'object' ? /** @type {{ importPath?: unknown }} */ (e).importPath : null;
    if (typeof p !== 'string' || !p) continue;
    const parts = p.replace(/\\/g, '/').replace(/^\.\//, '').split('/');
    parts.pop();
    if (parts[0] === '..' || p.startsWith('/') || parts.includes('..')) return null;
    dirs.push(parts.filter((x) => x && x !== '.'));
  }
  if (!dirs.length) return null;
  const common = [];
  for (let i = 0; dirs.every((d) => i < d.length && d[i] === dirs[0][i]); i++)
    common.push(dirs[0][i]);
  return common.length ? common.join('/') : null;
}

/**
 * What init detects in a package, given its config (empty for a new one). The stories folder and
 * the widths are read under the config's own folders where it sets them.
 * @param {{ dir: string, config?: Record<string, unknown> }} opts
 * @returns {Detected}
 */
export function detectSetup({ dir, config = {} }) {
  const storybook = detectStorybook(dir);
  const str = (/** @type {string} */ key) => {
    const v = getPath(config, key);
    return typeof v === 'string' && v ? v : null;
  };
  const staticDir = str('storybook.staticDir') ?? storybook.staticDir;
  const configDir = str('storybook.configDir') ?? storybook.configDir;
  const base = projectBase(dir);
  // a built Storybook inside the package, read only there
  const built = base && staticDir && !staticDir.startsWith('$') ? rootIn(base, staticDir) : null;
  const srcRoot = built
    ? storiesRoot(readJson(join(base ?? dir, built, 'index.json'), null))
    : null;
  const widths = detectWidths({
    dir,
    srcRoot: str('srcRoot') ?? srcRoot ?? 'src',
    configDir: configDir && !configDir.startsWith('$') ? configDir : null,
    staticDir: built,
    storeDir: str('store.dir') ?? '.pxsig',
  });
  return {
    srcRoot,
    storybook,
    // read from the running preview's toolbar (design §3.12): not detected without one
    modes: null,
    reactCompiler: null,
    widths: widths.candidates.length ? widths : null,
  };
}
