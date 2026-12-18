/**
 * The plain adapter forwards `DialogTitle` and `DialogDescription` `title` (contract 1.12.0), so
 * the inspector's cut id and reasons have a tooltip (build-config.test.mjs holds the copy in
 * examples/custom-ui identical). Rendered in process: Vite loads the TSX for server rendering, no
 * browser.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/** @type {import('vite').ViteDevServer | null} */
let vite = null;
before(async () => {
  const { createServer } = await import('vite');
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false },
  });
});
after(() => vite?.close());

test('plain: DialogTitle and DialogDescription forward title', async () => {
  const ui = await /** @type {import('vite').ViteDevServer} */ (vite).ssrLoadModule(
    fileURLToPath(new URL('../src/ui/adapters/plain/index.tsx', import.meta.url))
  );
  const id = 'components-card--a-long-story-id@dark';
  const title = renderToStaticMarkup(
    React.createElement(ui.DialogTitle, { mono: true, title: id }, id)
  );
  assert.match(title, /^<h2 [^>]*title="components-card--a-long-story-id@dark"/);
  const desc = renderToStaticMarkup(
    React.createElement(ui.DialogDescription, { micro: true, title: 'ssim 0.9' }, 'ssim 0.9')
  );
  assert.match(desc, /^<p [^>]*title="ssim 0.9"/);
  // No title given: no attribute.
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(ui.DialogTitle, {}, id)), /title=/);
});
