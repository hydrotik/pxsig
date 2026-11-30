/**
 * react-compiler.mjs — the React Compiler (babel-plugin-react-compiler) in this repository's
 * dashboard build (vite.config.mjs) and in the flows tests' build (test/flows-helpers.mjs), over the
 * dashboard's own sources: src/, the built-in adapters in src/ui/adapters included. An adapter
 * outside src/ (examples/custom-ui) and the design system are not compiled.
 *
 * Every component and hook in src/ must compile: a function the compiler skips (a bail-out: an
 * eslint-disable of a React rule, a try/catch around a conditional value, …) fails the build,
 * naming the file, line and reason, so a regression cannot ship quietly. test/react-compiler.test.mjs
 * checks the same over every source file without a build.
 *
 * Not used by `pxsig dashboard build` in a consumer project (build-config.mjs takes no compiler
 * unless its caller passes one), which needs no Babel. sync-dashboard-source.mjs does not ship
 * this file.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformAsync } from '@babel/core';
import reactCompilerPlugin from 'babel-plugin-react-compiler';

const here = path.dirname(fileURLToPath(import.meta.url));

/** The folder whose sources are compiled. */
export const SOURCES = path.join(here, 'src');

const posix = (/** @type {string} */ p) => p.split(path.sep).join('/');
const escape = (/** @type {string} */ s) => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');

/** A source file the compiler takes: TypeScript or JavaScript under src/, not a stylesheet. */
export const compiles = (/** @type {string} */ file) =>
  /\.[jt]sx?$/.test(file) && !file.endsWith('.css.ts') && !/\.d\.[cm]?ts$/.test(file);

/**
 * @typedef {{ file: string, line: number | null, kind: string, reason: string }} BailOut
 *   a function the compiler did not compile, and why
 */

/**
 * Compile one file. Returns the code (TypeScript kept: the React plugin strips it after), its
 * source map, how many functions compiled and the bail-outs.
 * @param {string} code
 * @param {string} file  an absolute path
 * @returns {Promise<{ code: string, map: import('@babel/core').BabelFileResult['map'], compiled: number, bailOuts: BailOut[] }>}
 */
export async function compileFile(code, file) {
  /** @type {BailOut[]} */
  const bailOuts = [];
  let compiled = 0;
  const logger = {
    /** @param {string | null} _file @param {{ kind: string, fnLoc?: { start?: { line?: number } } | null, detail?: { reason?: string, options?: { reason?: string } } | null, reason?: string }} e */
    logEvent(_file, e) {
      if (e.kind === 'CompileSuccess') compiled++;
      else if (e.kind === 'CompileError' || e.kind === 'PipelineError')
        bailOuts.push({
          file: posix(path.relative(here, file)),
          line: e.fnLoc?.start?.line ?? null,
          kind: e.kind,
          reason: e.detail?.reason ?? e.detail?.options?.reason ?? e.reason ?? 'unknown',
        });
    },
  };
  const out = await transformAsync(code, {
    filename: file,
    babelrc: false,
    configFile: false,
    sourceMaps: true,
    parserOpts: { plugins: file.endsWith('x') ? ['typescript', 'jsx'] : ['typescript'] },
    plugins: [[reactCompilerPlugin, { target: '19', logger }]],
  });
  return { code: out?.code ?? code, map: out?.map ?? null, compiled, bailOuts };
}

/** A bail-out as one line: `src/App.tsx:149 (CompileError) <reason>`. */
export const describe = (/** @type {BailOut} */ b) =>
  `${b.file}${b.line ? `:${b.line}` : ''} (${b.kind}) ${b.reason}`;

/**
 * The Vite plugin: compiles src/ before the React plugin's transform and fails on a bail-out.
 * @returns {import('vite').Plugin}
 */
export function reactCompiler() {
  return {
    name: 'pxsig-react-compiler',
    enforce: 'pre',
    // The compiler is most of the build's time (about 3 s, in JavaScript by nature): Rolldown's
    // plugin-timings notice would say so on every build.
    config: () => ({ build: { rolldownOptions: { checks: { pluginTimings: false } } } }),
    transform: {
      // Vite's ids use forward slashes on every OS. The filter keeps the bundler from calling this
      // hook for the thousands of other modules (the design system, React, the stylesheets).
      filter: { id: new RegExp(`^${escape(posix(SOURCES))}/`) },
      async handler(code, id) {
        const file = id.split('?')[0];
        if (!file.startsWith(`${posix(SOURCES)}/`) || !compiles(file)) return null;
        const r = await compileFile(code, file);
        if (r.bailOuts.length)
          this.error(
            `the React Compiler skipped ${r.bailOuts.length} function(s); fix each (never suppress a React rule):\n` +
              r.bailOuts.map(describe).join('\n')
          );
        return r.compiled ? { code: r.code, map: r.map ?? undefined } : null;
      },
    },
  };
}
