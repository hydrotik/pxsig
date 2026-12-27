/**
 * DiffViewer: compound, unstyled, accessible parts for comparing a baseline image with its latest
 * render. No CSS ships with it and no design system is involved: every part exposes its state as
 * `data-*` attributes, the shared geometry as CSS custom properties, and takes `className` (a string,
 * or a function of the part's state) and `render` (replace the element, keep the behaviour).
 *
 *   <DiffViewer.Root baseline={img} latest={img} mode={mode} onModeChange={setMode} actionsRef={ref}>
 *     <DiffViewer.ModeGroup label="View" />
 *     <DiffViewer.ZoomControls />
 *     <DiffViewer.Viewport label="Image stage">
 *       <DiffViewer.Pane>
 *         <DiffViewer.Frame>
 *           <DiffViewer.Layer kind="baseline" />
 *           <DiffViewer.Regions regions={regions} />
 *         </DiffViewer.Frame>
 *         <DiffViewer.Marker />
 *       </DiffViewer.Pane>
 *     </DiffViewer.Viewport>
 *     <DiffViewer.Probe>{(probe) => probe && `${probe.x}, ${probe.y}`}</DiffViewer.Probe>
 *   </DiffViewer.Root>
 *
 * Root renders no element: it holds the state (mode, swipe split, active region: each controlled or
 * not), the view transform and the pointer probe, so its parts can sit anywhere inside it (a
 * toolbar, the stage, a side panel). Pan and zoom are applied without a React render per frame:
 * the Viewport's custom properties change, and only ZoomControls and Probe re-render.
 *
 * Custom properties, set on the Viewport element:
 *   --dv-tx, --dv-ty     the image's offset in each pane (px)
 *   --dv-zoom            the scale (a number; divide stroke widths by it for constant lines)
 *   --dv-split-x         the swipe handle's offset in its pane (px)
 *   --dv-marker-x, --dv-marker-y, --dv-marker-size   the probed pixel's box (px)
 * Data attributes: Viewport [data-mode] [data-grabbing] [data-pixelated] (zoom ≥ 2); Pane
 * [data-pane]; Frame [data-frame]; Layer [data-kind]; Region [data-active]; Tile [data-tile];
 * Marker [data-visible]; ModeGroup items [data-mode] [data-checked]; SwipeHandle [data-dragging].
 */
import type { Probe as ProbeValue } from './types';

export {
  DIFF_MODES,
  type DiffMode,
  type DiffRegion,
  type DiffViewerActions,
  type Source,
} from './types';
/** The pixel under the pointer, in image coordinates, with both images' RGBA values there. */
export type Probe = ProbeValue;
export { useDiffViewer } from './context';
export { Root, type RootProps } from './Root';
export { Viewport, type ViewportProps, type ViewportState } from './Viewport';
export {
  Pane,
  type PaneProps,
  Frame,
  Layer,
  type LayerProps,
  Regions,
  type RegionsProps,
  Region,
  Marker,
  SwipeHandle,
  type SwipeHandleProps,
  ProbePart as Probe,
} from './parts';
export {
  ModeGroup,
  type ModeGroupProps,
  type ModeGroupState,
  ZoomControls,
  type ZoomControlsProps,
  type ZoomState,
} from './controls';
