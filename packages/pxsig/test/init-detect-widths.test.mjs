// lib/init/detect-widths.mjs: the breakpoint widths `pxsig init` offers. The parsers are called on
// strings; detectWidths reads the committed project under test/fixtures/init/project (CSS, Sass,
// vanilla-extract, a template literal, a breakpoints export, DTCG tokens, Tailwind 3 and 4, a
// Storybook preview, a built Storybook's CSS) and temporary trees for the edges. Nothing is written
// into the project and no process starts.
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cssTokenWidths,
  detectWidths,
  dtcgBreakpoints,
  exportedBreakpoints,
  previewViewports,
  queryWidths,
  suggestWidths,
  tailwindScreens,
  viewportWidths,
} from '../src/lib/init/detect-widths.mjs';
import { tempDir } from './fixture.mjs';

const project = fileURLToPath(new URL('./fixtures/init/project/', import.meta.url));

/**
 * @param {import('node:test').TestContext} t
 * @param {Record<string, string>} files
 */
const tree = (t, files) => {
  const root = tempDir('init-widths', t);
  for (const [p, v] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), v);
  }
  return root;
};

test('queryWidths: each condition is the first pixel of the band it opens', () => {
  const css = `
    @media (min-width: 768px) {} @media (max-width: 767.98px) {} @media (max-width: 1023px) {}
    @media (min-width: 48em) {} @media (min-width: 64rem) {} @media (min-width: 600.5px) {}
    @media (width >= 900px) {} @media (width > 900px) {} @media (width <= 899px) {}
    @media (width < 1100px) {} @media (400px <= width < 700px) {} @media (min-width: 50vw) {}`;
  assert.deepEqual(
    queryWidths(css).map((q) => q.width),
    [768, 768, 1024, 768, 1024, 601, 900, 901, 900, 1100, 400, 700]
  );
  assert.ok(queryWidths(css).every((q) => q.kind === 'media'));
});

test('queryWidths: a container query is told apart, in CSS and in a vanilla-extract key', () => {
  assert.deepEqual(
    queryWidths('@container card (min-width: 400px) {} @media (min-width: 500px) {}'),
    [
      { width: 400, kind: 'container' },
      { width: 500, kind: 'media' },
    ]
  );
  const ve = `{ '@container': { 'sidebar (inline-size > 30rem)': {} }, '@media': { 'screen and (min-width: 48em)': {} } }`;
  assert.deepEqual(queryWidths(ve), [
    { width: 481, kind: 'container' },
    { width: 768, kind: 'media' },
  ]);
  assert.deepEqual(queryWidths('a condition with no at-rule: (min-width: 640px)'), [
    { width: 640, kind: 'media' },
  ]);
});

test('queryWidths: no widths in heights, other units or plain code', () => {
  assert.deepEqual(
    queryWidths('@media (min-height: 600px) {} @media (min-width: 40ch) {} if (width > 768) {}'),
    []
  );
});

test('cssTokenWidths: --breakpoint-* and --screen-* custom properties', () => {
  assert.deepEqual(
    cssTokenWidths('@theme { --breakpoint-sm: 40rem; --screens-lg: 1024px; --space-4: 16px; }'),
    [
      { name: '--breakpoint-sm', width: 640 },
      { name: '--screens-lg', width: 1024 },
    ]
  );
});

test('exportedBreakpoints: objects, arrays and units; other exports ignored', () => {
  const ts = `
    export const breakpoints = { sm: 640, md: '768px', lg: '64rem', 'x-l': "1280px" } as const;
    export const screens = [480, 960];
    export const spacing = { sm: 8 };
    const breakpoints2 = { md: 999 };`;
  assert.deepEqual(exportedBreakpoints(ts), [
    { name: 'breakpoints.sm', width: 640 },
    { name: 'breakpoints.md', width: 768 },
    { name: 'breakpoints.lg', width: 1024 },
    { name: 'breakpoints.x-l', width: 1280 },
    { name: 'screens.0', width: 480 },
    { name: 'screens.1', width: 960 },
  ]);
});

test('tailwindScreens: screens and extend.screens, a max-only range opens the band above it', () => {
  const js = `export default { theme: { screens: { sm: '640px', '2xl': '1536px' },
    extend: { screens: { tablet: { max: '1023px' }, wide: { min: '1440px' } } } } };`;
  assert.deepEqual(tailwindScreens(js), [
    { name: 'screens.sm', width: 640 },
    { name: 'screens.2xl', width: 1536 },
    { name: 'screens.tablet.max', width: 1024 },
    { name: 'screens.wide.min', width: 1440 },
  ]);
});

test('dtcgBreakpoints: dimension tokens under breakpoint/screen groups, $type inherited', () => {
  const doc = {
    size: {
      breakpoint: {
        $type: 'dimension',
        md: { $value: '768px' },
        lg: { $value: { value: 1024, unit: 'px' } },
        xl: { $value: '80rem' },
        odd: { $value: '50%' },
      },
    },
    screens: {
      phone: { $type: 'dimension', $value: '390px' },
      label: { $type: 'string', $value: '1px' },
    },
    spacing: { $type: 'dimension', sm: { $value: '8px' } },
  };
  assert.deepEqual(dtcgBreakpoints(doc), [
    { name: 'size.breakpoint.md', width: 768 },
    { name: 'size.breakpoint.lg', width: 1024 },
    { name: 'size.breakpoint.xl', width: 1280 },
    { name: 'screens.phone', width: 390 },
  ]);
  assert.deepEqual(dtcgBreakpoints(null), []);
  assert.deepEqual(dtcgBreakpoints([1, 2]), []);
});

test('previewViewports and viewportWidths: presets with their names', () => {
  const preview = `viewports: { a: { name: 'Phone', styles: { width: '375px', height: '667px' } },
    b: { styles: { width: "1280px" } } }`;
  assert.deepEqual(previewViewports(preview), [
    { name: 'Phone', width: 375 },
    { name: null, width: 1280 },
  ]);
  assert.deepEqual(
    viewportWidths({
      mobile1: { name: 'Small mobile', styles: { width: '320px', height: '568px' } },
      tablet: { styles: { width: 834 } },
      fill: { name: 'Fill', styles: { width: '100%' } },
    }),
    [
      { name: 'Small mobile', width: 320 },
      { name: 'tablet', width: 834 },
    ]
  );
});

test('suggestWidths: one width below the first band, at most four bands, a desktop when none is above 1024', () => {
  assert.deepEqual(suggestWidths([]), []);
  assert.deepEqual(
    suggestWidths([
      { width: 768, weight: 3 },
      { width: 1024, weight: 1 },
    ]),
    [390, 768, 1024, 1280]
  );
  // b1 − 1 when the first band starts at or below 390
  assert.deepEqual(suggestWidths([{ width: 360, weight: 1 }]), [359, 360, 1280]);
  // the four with the most files; a tie goes to the narrower
  assert.deepEqual(
    suggestWidths([
      { width: 480, weight: 1 },
      { width: 640, weight: 1 },
      { width: 768, weight: 5 },
      { width: 1024, weight: 4 },
      { width: 1440, weight: 2 },
    ]),
    [390, 480, 768, 1024, 1440]
  );
});

test('detectWidths: the fixture project, every source, relative paths only', () => {
  const r = detectWidths({
    dir: project,
    srcRoot: 'src',
    configDir: '.storybook',
    staticDir: 'storybook-static',
  });
  assert.deepEqual(
    r.candidates.map((c) => c.width),
    [375, 400, 481, 640, 768, 1024, 1280, 1440, 1600]
  );
  const at = (/** @type {number} */ w) => r.candidates.find((c) => c.width === w)?.sources;
  assert.deepEqual(at(768), [
    { kind: 'media', count: 4, files: 3 },
    { kind: 'storybook-viewport', name: 'Tablet' },
    { kind: 'token', file: 'src/breakpoints.ts', name: 'breakpoints.md' },
    { kind: 'token', file: 'tailwind.config.js', name: 'screens.md' },
    { kind: 'token', file: 'tokens/breakpoints.tokens.json', name: 'size.breakpoint.md' },
  ]);
  assert.deepEqual(at(375), [{ kind: 'storybook-viewport', name: 'Phone' }]);
  assert.deepEqual(at(481), [{ kind: 'container', count: 1, files: 1 }]);
  assert.deepEqual(at(1024), [
    { kind: 'media', count: 2, files: 2 },
    { kind: 'token', file: 'src/breakpoints.ts', name: 'breakpoints.lg' },
    { kind: 'token', file: 'tailwind.config.js', name: 'screens.tablet.max' },
    { kind: 'token', file: 'tokens/breakpoints.tokens.json', name: 'size.breakpoint.lg' },
  ]);
  assert.deepEqual(at(1280), [
    { kind: 'media', count: 1, files: 1 },
    { kind: 'token', file: 'src/theme.css', name: '--breakpoint-xl' },
  ]);
  // the built Storybook's CSS
  assert.deepEqual(at(1440), [{ kind: 'media', count: 1, files: 1 }]);
  assert.deepEqual(r.suggestion, [390, 640, 768, 1024, 1280]);
  const files = r.candidates.flatMap((c) =>
    c.sources.flatMap((s) => ('file' in s ? [s.file] : []))
  );
  assert.ok(files.length > 0);
  for (const f of files) assert.ok(!isAbsolute(f) && !f.includes('\\') && !f.startsWith('..'), f);
  assert.ok(!JSON.stringify(r).includes(project));
});

test('detectWidths: presets from the running preview replace the preview file read', () => {
  const r = detectWidths({
    dir: project,
    configDir: '.storybook',
    viewports: { wide: { name: 'Wide', styles: { width: '1920px' } } },
  });
  const presets = r.candidates.filter((c) =>
    c.sources.some((s) => s.kind === 'storybook-viewport')
  );
  assert.deepEqual(presets, [
    { width: 1920, sources: [{ kind: 'storybook-viewport', name: 'Wide' }] },
  ]);
  // presets are listed, never suggested on their own
  assert.ok(!r.suggestion.includes(1920));
});

test('detectWidths: nothing found means no candidates and no suggestion', (t) => {
  const dir = tree(t, {
    'src/a.css': '.a { color: red; }',
    'README.md': '@media (min-width: 768px)',
  });
  assert.deepEqual(detectWidths({ dir }), { candidates: [], suggestion: [] });
  assert.deepEqual(detectWidths({ dir: join(dir, 'missing') }), { candidates: [], suggestion: [] });
});

test('detectWidths: node_modules, dot folders, symlinks and the static folder outside staticDir CSS are skipped', (t) => {
  const dir = tree(t, {
    'src/a.css': '@media (min-width: 700px) {}',
    'src/node_modules/x/b.css': '@media (min-width: 701px) {}',
    'src/.cache/c.css': '@media (min-width: 702px) {}',
    'node_modules/lib/tokens/d.json': JSON.stringify({
      breakpoints: { $type: 'dimension', a: { $value: '703px' } },
    }),
    'sb/tokens/e.json': JSON.stringify({
      breakpoints: { $type: 'dimension', a: { $value: '704px' } },
    }),
    'outside/f.css': '@media (min-width: 705px) {}',
  });
  try {
    symlinkSync(join(dir, 'outside'), join(dir, 'src/linked'));
  } catch {
    // no symlinks here (Windows without the privilege): the rest still holds
  }
  const r = detectWidths({ dir, staticDir: 'sb' });
  assert.deepEqual(
    r.candidates.map((c) => c.width),
    [700]
  );
});

test('detectWidths: srcRoot "." scans the whole project; a stories folder elsewhere is honoured', (t) => {
  const dir = tree(t, {
    'lib/ui/a.css': '@media (min-width: 720px) {}',
    'src/b.css': '@media (min-width: 800px) {}',
  });
  assert.deepEqual(
    detectWidths({ dir, srcRoot: 'lib' }).candidates.map((c) => c.width),
    [720]
  );
  assert.deepEqual(
    detectWidths({ dir, srcRoot: '.' }).candidates.map((c) => c.width),
    [720, 800]
  );
});

test('detectWidths: srcRoot "." skips coverage, build and the static folder; a nested preview.* is not read', () => {
  const r = detectWidths({
    dir: project,
    srcRoot: '.',
    configDir: '.storybook',
    staticDir: 'storybook-static',
  });
  const widths = r.candidates.map((c) => c.width);
  for (const w of [641, 1100, 2400, 999]) assert.ok(!widths.includes(w), String(w));
  assert.deepEqual(r.candidates.find((c) => c.width === 1440)?.sources, [
    { kind: 'media', count: 1, files: 1 },
  ]);
});

test('detectWidths: output folders and the pxsig store are never read', (t) => {
  const q = (/** @type {number} */ w) => `@media (min-width: ${w}px) {}`;
  const dir = tree(t, {
    'src/a.css': q(700),
    'src/dist/b.css': q(701),
    'out/c.css': q(702),
    'target/d.css': q(703),
    'src/__pxsig__/e.css': q(704),
    'visual/f.css': q(705),
    'dist/tokens/g.json': JSON.stringify({
      breakpoints: { $type: 'dimension', a: { $value: '706px' } },
    }),
  });
  const r = detectWidths({ dir, srcRoot: '.', storeDir: 'visual' });
  assert.deepEqual(
    r.candidates.map((c) => c.width),
    [700]
  );
});

test('detectWidths: a root outside the project, through .., an absolute path or a symlink, is not read', (t) => {
  const outer = tree(t, {
    'outside/x/a.css': '@media (min-width: 705px) {}',
    'outside/x/preview.ts': `{ p: { name: 'Out', styles: { width: '706px' } } }`,
    'proj/src/a.css': '@media (min-width: 700px) {}',
  });
  const dir = join(outer, 'proj');
  let linked = true;
  try {
    symlinkSync(join(outer, 'outside'), join(dir, 'srclink'));
  } catch {
    linked = false; // no symlinks here (Windows without the privilege)
  }
  const only700 = (/** @type {import('../src/types/init.js').DetectWidthsOptions} */ o) =>
    assert.deepEqual(
      detectWidths(o).candidates.map((c) => c.width),
      o.srcRoot === 'src' ? [700] : [],
      JSON.stringify(o)
    );
  only700({ dir, srcRoot: '../outside' });
  only700({ dir, srcRoot: join(outer, 'outside') });
  only700({ dir, srcRoot: 'src', staticDir: '../outside/x', configDir: '../outside/x' });
  if (linked) only700({ dir, srcRoot: 'srclink' });
  // an absolute root inside the project is read, and reported relative to it
  const r = detectWidths({ dir, srcRoot: join(dir, 'src') });
  assert.deepEqual(r.candidates, [
    { width: 700, sources: [{ kind: 'media', count: 1, files: 1 }] },
  ]);
});

test('suggestWidths: breakpoints 1px apart are one, the heavier width kept', () => {
  assert.deepEqual(
    suggestWidths([
      { width: 768, weight: 3 },
      { width: 769, weight: 2 },
    ]),
    [390, 768, 1280]
  );
  assert.deepEqual(
    suggestWidths([
      { width: 640, weight: 1 },
      { width: 641, weight: 2 },
    ]),
    [390, 641, 1280]
  );
  // a tie keeps the narrower
  assert.deepEqual(
    suggestWidths([
      { width: 1024, weight: 1 },
      { width: 1025, weight: 1 },
    ]),
    [390, 1024, 1280]
  );
});

test('suggestWidths: the lower width and the desktop come from every breakpoint, not the four chosen', () => {
  assert.deepEqual(
    suggestWidths([
      { width: 360, weight: 1 },
      { width: 600, weight: 5 },
      { width: 700, weight: 5 },
      { width: 900, weight: 5 },
      { width: 1000, weight: 5 },
      { width: 1440, weight: 1 },
    ]),
    [359, 600, 700, 900, 1000]
  );
});

test('suggestWidths: nothing outside 200..3840, the range capture.widths accepts', () => {
  assert.deepEqual(suggestWidths([{ width: 150, weight: 3 }]), []);
  assert.deepEqual(
    suggestWidths([
      { width: 200, weight: 1 },
      { width: 5000, weight: 1 },
    ]),
    [200, 1280]
  );
  assert.deepEqual(
    suggestWidths([
      { width: 150, weight: 9 },
      { width: 768, weight: 1 },
    ]),
    [390, 768, 1280]
  );
});

test('previewViewports: a name written after styles belongs to its own preset', () => {
  const text = `a: { styles: { width: '375px' }, name: 'Phone' },
    b: { styles: { width: '1280px' }, name: 'Desktop' },
    c: { styles: { width: '768px' } }`;
  assert.deepEqual(previewViewports(text), [
    { name: 'Phone', width: 375 },
    { name: 'Desktop', width: 1280 },
    { name: null, width: 768 },
  ]);
});

test('comments are ignored and case does not matter', () => {
  const css = `/* @media (min-width: 999px) {} */
    // "@media (max-width: 600px)"
    @MEDIA (MIN-WIDTH: 700PX) {} a { background: url(https://example.test/x.png) }`;
  assert.deepEqual(queryWidths(css), [{ width: 700, kind: 'media' }]);
  assert.deepEqual(
    exportedBreakpoints('export const breakpoints = { sm: 640 /* small */, md: 768 };'),
    [
      { name: 'breakpoints.sm', width: 640 },
      { name: 'breakpoints.md', width: 768 },
    ]
  );
  assert.deepEqual(cssTokenWidths('/* --breakpoint-x: 1px */ --Breakpoint-SM: 40REM;'), [
    { name: '--Breakpoint-SM', width: 640 },
  ]);
});

test('queryWidths: one pass, so a megabyte stays fast with or without an at-rule', () => {
  const css = '@media (min-width:768px){.a{b:c}}'.repeat(32 * 1024);
  const js = 'matchMedia("(min-width: 768px)");'.repeat(32 * 1024);
  for (const text of [css, js]) {
    const t0 = performance.now();
    const found = queryWidths(text);
    const ms = performance.now() - t0;
    assert.equal(found.length, 32 * 1024);
    // an earlier version rescanned the text before each match: seconds on a megabyte
    assert.ok(ms < 1000, `${Math.round(ms)} ms`);
  }
});
