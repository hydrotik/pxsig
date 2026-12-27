/**
 * What the diff viewer's parts share (DiffViewer.tsx): the Root's context, the store that zoom and
 * probe go through, and the `className` / `render` props every part takes.
 */
import React from 'react';
import type { DiffMode, DiffViewerActions, Probe, Source } from './types';

export type ClassName<S> = string | ((state: S) => string | undefined);
export type Render<S> = (
  props: React.HTMLAttributes<HTMLElement> & { ref?: React.Ref<HTMLElement> },
  state: S
) => React.ReactElement;
export const cls = <S>(c: ClassName<S> | undefined, state: S) =>
  typeof c === 'function' ? c(state) : c;

/** A tiny external store: zoom and probe change per frame, and only their readers re-render. */
export function createViewerStore() {
  let snap: { zoom: number; probe: Probe | null } = { zoom: 1, probe: null };
  const subs = new Set<() => void>();
  return {
    get: () => snap,
    set: (patch: Partial<typeof snap>) => {
      if (Object.entries(patch).every(([k, v]) => snap[k as keyof typeof snap] === v)) return;
      snap = { ...snap, ...patch };
      subs.forEach((f) => f());
    },
    subscribe: (f: () => void) => {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}

export interface Ctx {
  W: number;
  H: number;
  baseline: Source | null;
  latest: Source | null;
  mode: DiffMode;
  setMode: (m: DiffMode) => void;
  modes: readonly DiffMode[];
  split: number;
  setSplit: (v: number) => void;
  activeRegion: number;
  setActiveRegion: (i: number) => void;
  store: ReturnType<typeof createViewerStore>;
  actions: DiffViewerActions;
  /** The Viewport element registers itself here. */
  viewportRef: React.MutableRefObject<HTMLElement | null>;
  view: React.MutableRefObject<{ z: number; tx: number; ty: number }>;
  place: () => void;
  zoomAround: (z: number, cx: number, cy: number) => void;
  probeAt: (clientX: number, clientY: number, pane: HTMLElement) => void;
  clearProbe: () => void;
  pending: React.MutableRefObject<(() => void) | null>;
  /** The Viewport's: register its element, pan, drag, run a deferred fit / focus. */
  setViewport: (el: HTMLElement | null) => void;
  panBy: (dx: number, dy: number) => void;
  dragStart: (x: number, y: number) => void;
  dragMove: (x: number, y: number) => void;
  dragEnd: () => void;
  runPending: () => void;
}
export const DiffViewerContext = React.createContext<Ctx | null>(null);

/** The Root's state, for a custom part. */
export function useDiffViewer() {
  const c = React.useContext(DiffViewerContext);
  if (!c) throw new Error('DiffViewer parts must be inside <DiffViewer.Root>');
  return c;
}
export const useViewerState = <T>(pick: (s: { zoom: number; probe: Probe | null }) => T) => {
  const { store } = useDiffViewer();
  return React.useSyncExternalStore(store.subscribe, () => pick(store.get()));
};
