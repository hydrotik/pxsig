/** The diff viewer's public types (DiffViewer.tsx) and its list of modes. */

export type DiffMode = 'side' | 'swipe' | 'onion' | 'diff' | 'heat';
export const DIFF_MODES: readonly DiffMode[] = ['side', 'swipe', 'onion', 'diff', 'heat'];

/** An image, canvas or bitmap: anything 2D canvases draw. */
export type Source = HTMLImageElement | HTMLCanvasElement | ImageBitmap;
export interface DiffRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** The pixel under the pointer, in image coordinates, with both images' RGBA values there. */
export interface Probe {
  x: number;
  y: number;
  baseline: number[] | null;
  latest: number[] | null;
}
/** Imperative view changes (Root's `actionsRef`). Each waits until the viewport has a size. */
export interface DiffViewerActions {
  fit: () => void;
  zoomBy: (factor: number) => void;
  zoomTo: (zoom: number) => void;
  focus: (region: DiffRegion) => void;
}
