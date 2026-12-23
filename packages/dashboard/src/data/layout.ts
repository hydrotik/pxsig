/**
 * Where the files behind a verdict are served, under the data's `paths`: pxsig names the store's
 * folders (lib/workspace/project.mjs), the engine writes the renders and diffs in them, and the
 * server serves them, a baseline image out of its `.psig` (serve/pages.mjs). For the main check,
 * test/node-parity.test.mjs asks a server for each URL. A scenario's files are tools/scenarios.mjs's.
 */
import type { Data } from './types.ts';

export function storeFiles(
  P: Data['paths'],
  id: string,
  scenario?: { tag: string; name: string } | null
) {
  if (scenario) {
    const dir = `${P.diffRoot}${scenario.tag}/${scenario.name}/${id}`;
    return {
      before: `${P.renders}${scenario.tag}/control/${id}.png`,
      after: `${P.renders}${scenario.tag}/${scenario.name}/${id}.png`,
      baseSig: `${dir}.baseline.png`,
      curSig: `${dir}.current.png`,
      heat: `${dir}.diff.png`,
      page: `${dir}.diff.html`,
    };
  }
  return {
    before: `${P.renders}base/${id}.png`,
    after: `${P.renders}latest/${id}.png`,
    baseSig: `${P.diffRoot}latest/${id}.baseline.png`,
    curSig: `${P.diffRoot}latest/${id}.current.png`,
    heat: `${P.diffRoot}latest/${id}.diff.png`,
    page: `${P.diffRoot}latest/${id}.diff.html`,
  };
}
