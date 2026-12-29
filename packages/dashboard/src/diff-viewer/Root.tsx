/** The diff viewer's Root (DiffViewer.tsx): its state, the view transform and the probe. */
import React from 'react';
import { type Ctx, createViewerStore, DiffViewerContext } from './context';
import {
  DIFF_MODES,
  type DiffMode,
  type DiffViewerActions,
  type Probe,
  type Source,
} from './types';
import { useViewMoves } from './view-moves';

const sizeOf = (s: Source | null) =>
  !s
    ? [0, 0]
    : s instanceof HTMLImageElement
      ? [s.naturalWidth, s.naturalHeight]
      : [s.width, s.height];

function pixelsOf(s: Source | null): ImageData | null {
  if (!s) return null;
  try {
    const [w, h] = sizeOf(s);
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(s, 0, 0);
    return ctx.getImageData(0, 0, w, h);
  } catch {
    return null; // a tainted canvas (file://): no probe values
  }
}

/** A value that is controlled when `value` is defined, else held here. */
function useControllable<T>(
  value: T | undefined,
  initial: T,
  onChange?: (v: T) => void
): [T, (v: T) => void] {
  const [own, setOwn] = React.useState(initial);
  const controlled = value !== undefined;
  const current = controlled ? value : own;
  const set = React.useCallback(
    (v: T) => {
      if (!controlled) setOwn(v);
      onChange?.(v);
    },
    [controlled, onChange]
  );
  return [current, set];
}

export interface RootProps {
  /** The baseline image. Null for an entry with none yet: every mode shows `latest` alone. */
  baseline: Source | null;
  latest: Source | null;
  /** Pixel data for the probe. Read from the images when not given. */
  baselineData?: ImageData | null;
  latestData?: ImageData | null;
  mode?: DiffMode;
  defaultMode?: DiffMode;
  onModeChange?: (mode: DiffMode) => void;
  /** The modes offered by ModeGroup and its arrow keys. */
  modes?: readonly DiffMode[];
  /** Swipe position, 0–100 (percent of the width showing the baseline). */
  split?: number;
  defaultSplit?: number;
  onSplitChange?: (split: number) => void;
  /** The highlighted region's index, or -1. */
  activeRegion?: number;
  defaultActiveRegion?: number;
  onActiveRegionChange?: (index: number) => void;
  onZoomChange?: (zoom: number) => void;
  onProbeChange?: (probe: Probe | null) => void;
  actionsRef?: React.Ref<DiffViewerActions>;
  children: React.ReactNode;
}

export function Root(p: RootProps) {
  const [bw, bh] = sizeOf(p.baseline);
  const [lw, lh] = sizeOf(p.latest);
  const W = Math.max(bw, lw);
  const H = Math.max(bh, lh);
  const [mode, setMode] = useControllable<DiffMode>(
    p.mode,
    p.defaultMode ?? 'side',
    p.onModeChange
  );
  const [split, setSplit] = useControllable<number>(p.split, p.defaultSplit ?? 50, p.onSplitChange);
  const [activeRegion, setActiveRegion] = useControllable<number>(
    p.activeRegion,
    p.defaultActiveRegion ?? -1,
    p.onActiveRegionChange
  );
  const [store] = React.useState(createViewerStore);
  const viewportRef = React.useRef<HTMLElement | null>(null);
  const view = React.useRef({ z: 1, tx: 0, ty: 0 });
  const pending = React.useRef<(() => void) | null>(null);
  const onZoom = React.useRef(p.onZoomChange);
  const onProbe = React.useRef(p.onProbeChange);
  // The callbacks of the last render, before any layout effect (the Viewport's places the view).
  React.useInsertionEffect(() => {
    onZoom.current = p.onZoomChange;
    onProbe.current = p.onProbeChange;
  });

  const place = React.useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const { z, tx, ty } = view.current;
    el.style.setProperty('--dv-tx', `${tx}px`);
    el.style.setProperty('--dv-ty', `${ty}px`);
    el.style.setProperty('--dv-zoom', String(z));
    el.style.setProperty('--dv-split-x', `${tx + (W * split * z) / 100}px`);
    if (z >= 2) el.setAttribute('data-pixelated', '');
    else el.removeAttribute('data-pixelated');
    store.set({ zoom: z });
    onZoom.current?.(z);
  }, [W, split, store]);

  const zoomAround = React.useCallback(
    (z: number, cx: number, cy: number) => {
      z = Math.max(0.05, Math.min(64, z));
      const v = view.current;
      view.current = { z, tx: cx - ((cx - v.tx) * z) / v.z, ty: cy - ((cy - v.ty) * z) / v.z };
      place();
    },
    [place]
  );
  const actions = React.useMemo<DiffViewerActions>(() => {
    // The first pane's size, or null while it has none (a hidden iframe, a collapsed panel): calls
    // made then wait in `pending` and run once it is laid out.
    const paneSize = (): [number, number] | null => {
      const v = viewportRef.current?.querySelector<HTMLElement>('[data-pane]');
      if (!v) return [800, 600];
      return v.clientWidth && v.clientHeight ? [v.clientWidth, v.clientHeight] : null;
    };
    const sized = (run: (w: number, h: number) => void) => {
      const s = paneSize();
      if (!s) return void (pending.current = () => run(...(paneSize() ?? [800, 600])));
      pending.current = null;
      run(...s);
    };
    return {
      // Fill the frame, anchored to the top: centred horizontally, a small top margin, upscale
      // capped at 2× for small images.
      fit: () =>
        sized((w, h) => {
          const z = Math.min((w - 32) / W, (h - 32) / H, 2);
          view.current = { z, tx: (w - W * z) / 2, ty: 16 };
          place();
        }),
      zoomBy: (k) => sized((w, h) => zoomAround(view.current.z * k, w / 2, h / 2)),
      zoomTo: (z) =>
        sized((w, h) => {
          view.current = { z, tx: (w - W * z) / 2, ty: Math.min(16, (h - H * z) / 2) };
          place();
        }),
      focus: (r) =>
        sized((w, h) => {
          const z = Math.max(0.25, Math.min((w - 48) / r.w, (h - 48) / r.h, 12));
          view.current = { z, tx: w / 2 - (r.x + r.w / 2) * z, ty: h / 2 - (r.y + r.h / 2) * z };
          place();
        }),
    };
  }, [W, H, place, zoomAround]);
  React.useImperativeHandle(p.actionsRef, () => actions, [actions]);

  const data = React.useMemo(
    () => ({
      baseline: p.baselineData !== undefined ? p.baselineData : pixelsOf(p.baseline),
      latest: p.latestData !== undefined ? p.latestData : pixelsOf(p.latest),
    }),
    [p.baseline, p.latest, p.baselineData, p.latestData]
  );
  const probeAt = React.useCallback(
    (clientX: number, clientY: number, pane: HTMLElement) => {
      const el = viewportRef.current;
      const r = pane.getBoundingClientRect();
      const { z, tx, ty } = view.current;
      const x = Math.floor((clientX - r.left - tx) / z);
      const y = Math.floor((clientY - r.top - ty) / z);
      const inside = x >= 0 && y >= 0 && x < W && y < H;
      if (el) {
        el.style.setProperty('--dv-marker-x', `${tx + x * z}px`);
        el.style.setProperty('--dv-marker-y', `${ty + y * z}px`);
        el.style.setProperty('--dv-marker-size', `${Math.max(z, 1)}px`);
        el.querySelectorAll<HTMLElement>('[data-marker]').forEach((m) => {
          m.hidden = !inside;
          if (inside) m.setAttribute('data-visible', '');
          else m.removeAttribute('data-visible');
        });
      }
      const px = (img: ImageData | null) => {
        if (!img || x >= img.width || y >= img.height) return null;
        const i = (y * img.width + x) * 4;
        return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
      };
      const probe = inside ? { x, y, baseline: px(data.baseline), latest: px(data.latest) } : null;
      store.set({ probe });
      onProbe.current?.(probe);
    },
    [W, H, data, store]
  );
  const clearProbe = React.useCallback(() => {
    viewportRef.current
      ?.querySelectorAll<HTMLElement>('[data-marker]')
      .forEach((m) => ((m.hidden = true), m.removeAttribute('data-visible')));
    store.set({ probe: null });
    onProbe.current?.(null);
  }, [store]);

  const moves = useViewMoves(viewportRef, view, pending, place);

  const modes = p.modes ?? DIFF_MODES;
  const value: Ctx = {
    W,
    H,
    baseline: p.baseline,
    latest: p.latest,
    mode,
    setMode,
    modes,
    split,
    setSplit,
    activeRegion,
    setActiveRegion,
    store,
    actions,
    viewportRef,
    view,
    place,
    zoomAround,
    probeAt,
    clearProbe,
    pending,
    ...moves,
  };
  return <DiffViewerContext value={value}>{p.children}</DiffViewerContext>;
}
