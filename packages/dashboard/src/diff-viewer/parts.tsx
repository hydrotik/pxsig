/** The diff viewer's drawn parts (DiffViewer.tsx): panes, layers, regions, marker, swipe handle, probe. */
import React from 'react';
import { type ClassName, cls, type Render, useDiffViewer, useViewerState } from './context';
import type { DiffMode, DiffRegion, Probe, Source } from './types';

export interface PaneProps {
  className?: ClassName<{ mode: DiffMode }>;
  render?: Render<{ mode: DiffMode }>;
  children?: React.ReactNode;
}
/** One view of the image (side by side has two). The probe and the wheel zoom measure from it. */
export function Pane({ className, render, children }: PaneProps) {
  const { mode } = useDiffViewer();
  const props = { className: cls(className, { mode }), 'data-pane': '', children };
  return render ? render(props, { mode }) : <div {...props} />;
}

/** The image box, W × H, moved and scaled by the view (`--dv-tx`, `--dv-ty`, `--dv-zoom`). */
export function Frame({
  className,
  render,
  children,
}: {
  className?: ClassName<{ zoom: number }>;
  render?: Render<{ width: number; height: number }>;
  children?: React.ReactNode;
}) {
  const { W, H } = useDiffViewer();
  const props = {
    className: cls(className, { zoom: 1 }),
    'data-frame': '',
    style: {
      inlineSize: W,
      blockSize: H,
      transform: 'translate(var(--dv-tx, 0px), var(--dv-ty, 0px)) scale(var(--dv-zoom, 1))',
    },
    children,
  };
  return render ? render(props, { width: W, height: H }) : <div {...props} />;
}

export interface LayerProps {
  /** Which image: `baseline`, `latest`, or an overlay (`diff`, `highlight`, `heat`) given as `source`. */
  kind: 'baseline' | 'latest' | 'diff' | 'highlight' | 'heat';
  /** The image to paint. Default: the Root's baseline or latest. */
  source?: Source | null;
  /** `split`: show only the part left of the swipe handle. */
  clip?: 'split';
  opacity?: number;
  /** Canvas global alpha while painting, 0–1. */
  alpha?: number;
  blend?: React.CSSProperties['mixBlendMode'];
  /** Scale the source to the frame (overlays at another resolution). */
  stretch?: boolean;
  className?: string;
}
/** One image painted at its pixel size onto a canvas the size of the frame, without smoothing. */
export function Layer({
  kind,
  source,
  clip,
  opacity,
  alpha,
  blend,
  stretch,
  className,
}: LayerProps) {
  const c = useDiffViewer();
  const src =
    source !== undefined
      ? source
      : kind === 'baseline'
        ? c.baseline
        : kind === 'latest'
          ? c.latest
          : null;
  const ref = React.useRef<HTMLCanvasElement>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ctx = el.getContext('2d')!;
    ctx.clearRect(0, 0, c.W, c.H);
    ctx.imageSmoothingEnabled = false;
    if (!src) return;
    if (alpha !== undefined) ctx.globalAlpha = alpha;
    if (stretch) ctx.drawImage(src, 0, 0, c.W, c.H);
    else ctx.drawImage(src, 0, 0);
    ctx.globalAlpha = 1;
  });
  const style: React.CSSProperties = {
    ...(clip === 'split' ? { clipPath: `inset(0 ${100 - c.split}% 0 0)` } : {}),
    ...(opacity !== undefined ? { opacity } : {}),
    ...(blend ? { mixBlendMode: blend } : {}),
  };
  return (
    <canvas
      ref={ref}
      width={c.W}
      height={c.H}
      className={className}
      data-kind={kind}
      style={Object.keys(style).length ? style : undefined}
    />
  );
}

// --- Regions -------------------------------------------------------------------------------------

export interface RegionsProps {
  regions: DiffRegion[];
  /** Changed tiles, by row-major index, of `size` px squares. */
  tiles?: { indices: number[]; size: number } | null;
  className?: string;
  /** Renders each region; default `<DiffViewer.Region>`. */
  children?: (region: DiffRegion, index: number) => React.ReactNode;
}
/** Region outlines and tiles over the image, as one SVG in image coordinates. Decorative. */
export function Regions({ regions, tiles, className, children }: RegionsProps) {
  const { W, H } = useDiffViewer();
  if (!regions.length && !tiles?.indices.length) return null;
  const cols = tiles ? Math.ceil(W / tiles.size) : 0;
  return (
    <svg className={className} viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
      {tiles?.indices.map((i) => (
        <rect
          key={`t${i}`}
          data-tile=""
          x={(i % cols) * tiles.size}
          y={Math.floor(i / cols) * tiles.size}
          width={tiles.size}
          height={tiles.size}
        />
      ))}
      {regions.map((r, i) =>
        children ? (
          <React.Fragment key={i}>{children(r, i)}</React.Fragment>
        ) : (
          <Region key={i} region={r} index={i} />
        )
      )}
    </svg>
  );
}

/** One region's outline; `[data-active]` when it is the active region. */
export function Region({ region: r, index }: { region: DiffRegion; index: number }) {
  const { activeRegion } = useDiffViewer();
  return (
    <rect
      x={r.x - 0.5}
      y={r.y - 0.5}
      width={r.w + 1}
      height={r.h + 1}
      {...(index === activeRegion ? { 'data-active': '' } : {})}
    />
  );
}

// --- Marker, SwipeHandle -------------------------------------------------------------------------

/** The probed pixel's box, positioned by `--dv-marker-*`. Hidden while the pointer is off the image. */
export function Marker({ className, render }: { className?: string; render?: Render<object> }) {
  const props = {
    className,
    'data-marker': '',
    hidden: true,
    style: {
      insetInlineStart: 'var(--dv-marker-x)',
      insetBlockStart: 'var(--dv-marker-y)',
      inlineSize: 'var(--dv-marker-size)',
      blockSize: 'var(--dv-marker-size)',
    },
  };
  return render ? render(props, {}) : <div {...props} />;
}

export interface SwipeHandleProps {
  label: string;
  className?: ClassName<{ split: number; dragging: boolean }>;
  /** Arrow-key step, in percent. Default 2. */
  step?: number;
}
/** The swipe divider: a slider (0–100) dragged with the pointer or moved with the arrow keys. */
export function SwipeHandle({ label, className, step = 2 }: SwipeHandleProps) {
  const c = useDiffViewer();
  const [dragging, setDragging] = React.useState(false);
  const set = (v: number) => c.setSplit(Math.round(Math.max(0, Math.min(100, v))));
  return (
    <div
      className={cls(className, { split: c.split, dragging })}
      data-handle=""
      {...(dragging ? { 'data-dragging': '' } : {})}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a drag handle: a range input draws a track
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuenow={c.split}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={`${c.split}%`}
      style={{ insetInlineStart: 'var(--dv-split-x)' }}
      onPointerDown={(e) => {
        e.stopPropagation();
        const h = e.currentTarget;
        h.setPointerCapture?.(e.pointerId);
        setDragging(true);
        const pane = h.parentElement!;
        const move = (ev: PointerEvent) => {
          const r = pane.getBoundingClientRect();
          set(((ev.clientX - r.left - c.view.current.tx) / c.view.current.z / c.W) * 100);
        };
        h.addEventListener('pointermove', move);
        h.addEventListener(
          'pointerup',
          () => (h.removeEventListener('pointermove', move), setDragging(false)),
          { once: true }
        );
      }}
      onKeyDown={(e) => {
        const k = e.key;
        if (k === 'ArrowLeft' || k === 'ArrowDown') set(c.split - step);
        else if (k === 'ArrowRight' || k === 'ArrowUp') set(c.split + step);
        else if (k === 'Home') set(0);
        else if (k === 'End') set(100);
        else return;
        e.preventDefault();
      }}
    />
  );
}

// --- Probe ---------------------------------------------------------------------------------------

/** Renders its children with the pixel under the pointer (null when there is none). */
export function ProbePart({ children }: { children: (probe: Probe | null) => React.ReactNode }) {
  const probe = useViewerState((s) => s.probe);
  return <>{children(probe)}</>;
}
