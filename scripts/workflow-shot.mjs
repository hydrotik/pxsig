#!/usr/bin/env node
/// <reference lib="dom" />
// (The DOM lib: `page.evaluate`'s callback runs in the page.)
/**
 * workflow-shot.mjs — the README's workflow infographic, in both themes, from the design system the
 * dashboard builds on (design-system.json's pin, fetched by `pnpm ds:fetch`).
 *
 *   node scripts/workflow-shot.mjs [--out docs/product-shots] [--raw] [--html <file>]
 *
 * The lanes and the page are scripts/lib/workflow-graphic.mjs. This reads the design system's
 * tokens (colour roles in light and dark, spacing, radii, type, the small shadow), its two variable
 * fonts and its lucide icons, renders the page with Playwright at 2x in each theme and writes
 *   workflow-light.png  workflow-dark.png
 * compressed losslessly with oxipng or zopflipng when one is on the PATH (--raw: no). It fails, and
 * leaves the images in place untouched, when a card is off whole pixels, overflows, or a connector
 * or label crosses a card. `--html` also
 * writes the light page, to look at in a browser.
 *
 * Needs the design system (`pnpm ds:fetch`; PXSIG_DS_DIR as there) and Playwright's Chromium.
 */
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { colours, ICONS, page, px, token, WORKFLOW_SHOTS } from './lib/workflow-graphic.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const argv = process.argv.slice(2);
const flag = (/** @type {string} */ name) => {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const v = argv[i + 1];
  if (!v || v.startsWith('--')) usage();
  return v;
};
function usage() {
  console.error('usage: node scripts/workflow-shot.mjs [--out <dir>] [--raw] [--html <file>]');
  process.exit(2);
}
for (const a of argv) if (a.startsWith('--') && !['--out', '--raw', '--html'].includes(a)) usage();
const out = resolve(flag('--out') ?? join(repo, 'docs', 'product-shots'));
const htmlOut = flag('--html');
const log = (/** @type {string} */ m) => console.log(`[workflow] ${m}`);

// The design system at its pin: the checkout ds-fetch.mjs makes, and its stamp.
const ds = resolve(repo, process.env.PXSIG_DS_DIR ?? join('target', 'design-system'));
/** @param {string} f */
const commitOf = (f) =>
  /** @type {{ commit?: string }} */ (JSON.parse(readFileSync(f, 'utf8'))).commit ?? null;
const pin = commitOf(join(repo, 'design-system.json'));
const stampFile = `${ds}.stamp.json`;
const stamp = existsSync(stampFile) ? commitOf(stampFile) : null;
if (stamp !== pin) {
  console.error(`[workflow] the design system is not at its pin ${pin}: run pnpm ds:fetch`);
  process.exit(1);
}
const tokens = join(ds, 'packages', 'hy-tokens', 'src', 'tokens');
const json = (/** @type {string} */ f) =>
  /** @type {unknown} */ (JSON.parse(readFileSync(join(tokens, f), 'utf8')));
const [font, space, radii, shadow] = ['font', 'space', 'radii', 'shadow'].map((f) =>
  json(`${f}.json`)
);
const pal = colours(json('primitives.json'), json('semantic.json'));

// The fonts and icons, from the design system's own dependencies.
const fromDs = createRequire(join(ds, 'packages', 'hy-design-system', 'package.json'));
const woff = (/** @type {string} */ pkg, /** @type {string} */ file) =>
  readFileSync(join(dirname(fromDs.resolve(`${pkg}/package.json`)), 'files', file)).toString(
    'base64'
  );
const fonts = {
  sans: woff('@fontsource-variable/inter', 'inter-latin-wght-normal.woff2'),
  mono: woff('@fontsource-variable/jetbrains-mono', 'jetbrains-mono-latin-wght-normal.woff2'),
};
const lucide = join(dirname(fromDs.resolve('lucide-react/package.json')), 'dist', 'esm', 'icons');
/** @type {Record<string, string>} */
const icons = {};
for (const name of ICONS) {
  const mod = /** @type {{ __iconNode: [string, Record<string, string>][] }} */ (
    await import(pathToFileURL(join(lucide, `${name}.js`)).href)
  );
  const body = mod.__iconNode
    .map(
      ([tag, a]) =>
        `<${tag} ${Object.entries(a)
          .filter(([k]) => k !== 'key')
          .map(([k, v]) => `${k}="${v}"`)
          .join(' ')}/>`
    )
    .join('');
  icons[name] =
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/** @param {'light' | 'dark'} theme */
const html = (theme) =>
  page({
    colours: pal[theme],
    space: (k) => px(token(space, `space.${k}`)),
    radius: (k) => px(token(radii, `radii.${k}`)),
    size: (k) => px(token(font, `font.size.${k}`)),
    sans: token(font, 'font.family.sans'),
    mono: token(font, 'font.family.mono'),
    caps: token(font, 'font.letterSpacing.caps'),
    shadow: token(shadow, 'shadow.sm', theme === 'dark'),
    fonts,
    icons,
  });
if (htmlOut) writeFileSync(resolve(htmlOut), html('light'));

// pxsig's own Playwright (its dependency), required from its package.
const fromPxsig = createRequire(join(repo, 'packages', 'pxsig', 'package.json'));
const { chromium } = /** @type {import('./types-release.js').ShotsPlaywright} */ (
  fromPxsig('playwright')
);
// Rendered into a temporary folder; the committed images change only when both themes pass.
const tmp = mkdtempSync(join(tmpdir(), 'pxsig-workflow-'));
const browser = await chromium.launch();
let failed = false;
try {
  for (const [i, theme] of /** @type {const} */ (['light', 'dark']).entries()) {
    const ctx = await browser.newContext({
      viewport: { width: 1200, height: 800 },
      deviceScaleFactor: 2,
      colorScheme: theme,
      reducedMotion: 'reduce',
    });
    const p = await ctx.newPage();
    await p.setContent(html(theme));
    await p.waitForFunction(
      () => /** @type {{ __problems?: string[] }} */ (/** @type {unknown} */ (window)).__problems
    );
    const problems = await p.evaluate(
      () =>
        /** @type {string[]} */ (
          /** @type {{ __problems?: string[] }} */ (/** @type {unknown} */ (window)).__problems
        )
    );
    for (const m of problems) console.error(`[workflow] ${theme}: ${m}`);
    failed ||= problems.length > 0;
    const file = join(tmp, WORKFLOW_SHOTS[i]);
    writeFileSync(file, await p.locator('#frame').screenshot());
    compress(file);
    await ctx.close();
  }
  if (!failed)
    for (const name of WORKFLOW_SHOTS) {
      const file = join(out, name);
      copyFileSync(join(tmp, name), file);
      log(
        `${file.startsWith(repo) ? file.slice(repo.length) : file} · ${(statSync(file).size / 1024).toFixed(0)} KB`
      );
    }
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
if (failed) {
  console.error('[workflow] nothing written: the images in place are unchanged');
  process.exit(1);
}

/** @param {string} file */
function compress(file) {
  const has = (/** @type {string} */ t) =>
    spawnSync(t, ['--help'], { stdio: 'ignore' }).error === undefined;
  if (argv.includes('--raw')) return;
  if (has('oxipng')) spawnSync('oxipng', ['-o', '4', '--strip', 'safe', file], { stdio: 'ignore' });
  else if (has('zopflipng')) spawnSync('zopflipng', ['-y', file, file], { stdio: 'ignore' });
}
