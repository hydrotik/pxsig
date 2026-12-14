/**
 * types/init.d.ts — what `pxsig init` detects in a project before it asks (lib/init/). Paths in
 * these shapes are relative to the project folder, with `/` separators: never absolute.
 */

/** Where a candidate width was seen. */
export type WidthSource =
  /** `@media` width conditions: `count` occurrences in `files` files. */
  | { kind: 'media'; count: number; files: number }
  /** `@container` width conditions, counted the same way. */
  | { kind: 'container'; count: number; files: number }
  /** A Storybook viewport preset; `name` is its label, else its key, else null. */
  | { kind: 'storybook-viewport'; name: string | null }
  /** A design-system breakpoint token (DTCG, a `breakpoints`/`screens` export, Tailwind screens, a `--breakpoint-*` property). */
  | { kind: 'token'; file: string; name: string };

/** One width, in whole CSS pixels, with every place it came from. */
export interface WidthCandidate {
  width: number;
  sources: WidthSource[];
}

/** detectWidths' result: candidates ascending by width, and the widths suggested from them. */
export interface DetectedWidths {
  candidates: WidthCandidate[];
  /** `capture.widths` to offer as the default; empty when nothing was detected. */
  suggestion: number[];
}

/** A Storybook viewport preset as the preview holds it (`parameters.viewport.viewports` / `options`). */
export interface ViewportPreset {
  name?: string;
  styles?: { width?: string | number; height?: string | number };
}

export interface DetectWidthsOptions {
  /** The project folder. Nothing outside it is read (a root that resolves outside, through `..` or a symlink, is skipped); every path reported is relative to it. */
  dir: string;
  /** The stories folder, relative to `dir` (`srcRoot`). Default `src`. */
  srcRoot?: string;
  /** The Storybook config folder, relative to `dir` (`.storybook`), for the static preview scan. */
  configDir?: string | null;
  /** The built Storybook, relative to `dir`: its CSS is scanned too. */
  staticDir?: string | null;
  /** The pxsig store folder, relative to `dir`: never read. */
  storeDir?: string | null;
  /** Viewport presets read from the running preview; when given, the preview file is not scanned. */
  viewports?: Record<string, ViewportPreset> | null;
}
