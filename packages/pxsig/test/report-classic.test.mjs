/**
 * The dashboard's page is its classic build (classic/: one classic script, which also runs from
 * disk): serve serves it and the static report is made from it; a folder without one (made by hand)
 * is used as it is.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { inlineData } from '../src/lib/dashboard-dir.mjs';
import { dashboardDir, dashboardPageDir, pageWithData, useDashboard } from '../src/report.mjs';

const page = (/** @type {string} */ script) =>
  `<!doctype html><head><!--pxsig:data-->${script}</head><body><div id="root"></div></body>`;

test('the page is the classic build; a folder without one as it is', () => {
  const saved = dashboardDir;
  const dir = mkdtempSync(join(tmpdir(), 'pxsig-report-classic-'));
  try {
    writeFileSync(
      join(dir, 'index.html'),
      page('<script type="module" crossorigin src="./assets/app.js"></script>')
    );
    useDashboard(dir);
    assert.equal(dashboardPageDir(), dir, 'no classic/: the folder itself');
    mkdirSync(join(dir, 'classic', 'assets'), { recursive: true });
    writeFileSync(
      join(dir, 'classic', 'index.html'),
      page('<script defer src="./assets/app.js"></script>')
    );
    assert.equal(dashboardPageDir(), join(dir, 'classic'));
    const html = pageWithData(/** @type {any} */ ({ project: 'demo' }));
    assert.match(html, /<script defer src="\.\/assets\/app\.js"><\/script>/);
    assert.doesNotMatch(html, /type="module"/);
    assert.match(html, /<script id="pxsig-data">window\.PXSIG=\{"project":"demo","static":true\}/);
  } finally {
    useDashboard(saved);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('inlined data is the data, whatever its strings hold', () => {
  const html = page('<script src="./assets/app.js"></script>');
  for (const title of ["costs $' now", 'a $` b', 'x $& y', '$1', '</script><!-- z'])
    for (const shell of [
      html,
      html.replace('<!--pxsig:data-->', '<script id="pxsig-data">old</script>'),
    ]) {
      const out = inlineData(shell, { title });
      const m = out.match(/<script id="pxsig-data">window\.PXSIG=([\s\S]*?)<\/script>/);
      assert.ok(m, title);
      assert.deepEqual(JSON.parse(m[1]), { title }, title);
      assert.equal(out.match(/<script/g)?.length, 2, `${title}: no script added or lost`);
      assert.doesNotMatch(m[1], /<!--/, title);
      assert.ok(out.endsWith('<body><div id="root"></div></body>'), title);
    }
});
