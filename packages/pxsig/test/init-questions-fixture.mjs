/** Shared by init-questions*.test.mjs: detected values, and a resolveAnswers shorthand (no detected values). */
import { resolveAnswers } from '../src/lib/init/questions.mjs';

export const detected = {
  srcRoot: 'lib',
  storybook: { configDir: '.storybook', staticDir: null },
  modes: { light: { globals: 'theme:light' }, dark: { globals: 'theme:dark' } },
  widths: {
    candidates: [
      { width: 640, sources: [{ kind: 'media', count: 3, files: 2 }] },
      { width: 768, sources: [{ kind: 'storybook-viewport', name: 'Tablet' }] },
      { width: 1024, sources: [{ kind: 'token', file: 'tokens/size.json', name: 'lg' }] },
    ],
    suggestion: [390, 640, 1024, 1280],
  },
};

/** @param {Record<string, unknown>} [answers] @param {object} [more] */
export const run = (answers = {}, more = {}) =>
  resolveAnswers({ dirName: 'web', answers, ...more });
