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
    { kind: 'token', file: 'tokens/breakpoints.tokens.json', name: 'size.breakpoint.md' },
    { kind: 'token', file: 'tailwind.config.js', name: 'screens.md' },
  ]);
  assert.deepEqual(at(375), [{ kind: 'storybook-viewport', name: 'Phone' }]);
  assert.deepEqual(at(481), [{ kind: 'container', count: 1, files: 1 }]);
  assert.deepEqual(at(1024), [
    { kind: 'media', count: 2, files: 2 },
    { kind: 'token', file: 'src/breakpoints.ts', name: 'breakpoints.lg' },
    { kind: 'token', file: 'tokens/breakpoints.tokens.json', name: 'size.breakpoint.lg' },
    { kind: 'token', file: 'tailwind.config.js', name: 'screens.tablet.max' },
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
