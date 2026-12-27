/**
 * react-page.mjs — React 19's CommonJS builds, from the dashboard's own dependencies, as one script
 * for a page (a small module table: no bundler, no network). The page then has `window.__require`.
 * Shared by the render-counting and React probe browser tests.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * The script for a build, or null when the dashboard's React is not installed. The build and the
 * module names written into it are the fixed strings below, none with a quote in it.
 */
export const reactBundle = (() => {
  try {
    const dash = createRequire(join(here, '..', '..', 'dashboard', 'package.json'));
    const dir = (/** @type {NodeJS.Require} */ r, /** @type {string} */ p) =>
      dirname(r.resolve(`${p}/package.json`));
    const reactDir = dir(dash, 'react');
    const domDir = dir(dash, 'react-dom');
    const schedDir = dir(createRequire(join(domDir, 'package.json')), 'scheduler');
    /** @param {'development' | 'production'} build */
    const files = (build) => ({
      react: join(reactDir, 'cjs', `react.${build}.js`),
      'react/compiler-runtime': join(reactDir, 'cjs', `react-compiler-runtime.${build}.js`),
      scheduler: join(schedDir, 'cjs', `scheduler.${build}.js`),
      'react-dom': join(domDir, 'cjs', `react-dom.${build}.js`),
      'react-dom/client': join(domDir, 'cjs', `react-dom-client.${build}.js`),
    });
    /** @param {'development' | 'production'} build */
    return (build) =>
      `(() => { const process = { env: { NODE_ENV: '${build}' } }; const defs = {}; const cache = {};
const require = (n) => { if (cache[n]) return cache[n].exports; const m = { exports: {} }; cache[n] = m; defs[n](m, m.exports); return m.exports; };
${Object.entries(files(build))
  .map(([n, f]) => `defs['${n}'] = function (module, exports) {\n${readFileSync(f, 'utf8')}\n};`)
  .join('\n')}
window.__require = require; })();`;
  } catch {
    return null;
  }
})();
