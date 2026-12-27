/** The diff viewer's Viewport (DiffViewer.tsx): the stage that pans, zooms and probes. */
import React from 'react';
import { type ClassName, cls, type Render, useDiffViewer } from './context';
import type { DiffMode } from './types';

export interface ViewportState {
  mode: DiffMode;
  grabbing: boolean;
}
export interface ViewportProps {
  /** Accessible name of the stage. */
  label: string;
  className?: ClassName<ViewportState>;
  style?: React.CSSProperties;
  /** Keys on the focused stage: + / − zoom, 0 actual size, F fit, arrows pan. Default on. */
  keyboard?: boolean;
  render?: Render<ViewportState>;
  children?: React.ReactNode;
}

/** The interactive stage: drag to pan, wheel to zoom, pointer to probe. Holds the panes. */
export function Viewport({
  label,
  className,
  style,
  keyboard = true,
  render,
  children,
}: ViewportProps) {
  const c = useDiffViewer();
  const [grabbing, setGrabbing] = React.useState(false);
  const { setViewport: ref, place, viewportRef, runPending } = c;
  React.useLayoutEffect(() => place());
  // A deferred fit / focus runs as soon as the first pane gets a size.
  React.useEffect(() => {
    const v = viewportRef.current?.querySelector<HTMLElement>('[data-pane]');
    if (!v) return;
    const ro = new ResizeObserver(() => {
      if (v.clientWidth && v.clientHeight) runPending();
    });
    ro.observe(v);
    return () => ro.disconnect();
  }, [viewportRef, runPending]);
  // Wheel zoom needs a non-passive listener.
  React.useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = (e.target as HTMLElement).closest('[data-pane]') ?? el.querySelector('[data-pane]');
      if (!v) return;
      const r = v.getBoundingClientRect();
      c.zoomAround(
        c.view.current.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)),
        e.clientX - r.left,
        e.clientY - r.top
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });
  const state: ViewportState = { mode: c.mode, grabbing };
  const props: React.HTMLAttributes<HTMLElement> & {
    ref: React.Ref<HTMLElement>;
    'data-mode': string;
    'data-grabbing'?: string;
  } = {
    ref,
    className: cls(className, state),
    style,
    tabIndex: 0,
    role: 'group',
    'aria-label': label,
    'aria-roledescription': 'image comparison',
    'data-mode': c.mode,
    ...(grabbing ? { 'data-grabbing': '' } : {}),
    onPointerDown: (e) => {
      if (e.button !== 0) return;
      c.dragStart(e.clientX, e.clientY);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setGrabbing(true);
    },
    onPointerUp: () => {
      c.dragEnd();
      setGrabbing(false);
    },
    onPointerMove: (e) => {
      c.dragMove(e.clientX, e.clientY);
      const pane = (e.target as HTMLElement).closest<HTMLElement>('[data-pane]');
      if (pane) c.probeAt(e.clientX, e.clientY, pane);
    },
    onPointerLeave: () => c.clearProbe(),
    onKeyDown: (e) => {
      if (
        !keyboard ||
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.target !== e.currentTarget
      )
        return;
      const pan = (dx: number, dy: number) => c.panBy(dx, dy);
      const k = e.key;
      const run = (f: () => void) => (e.preventDefault(), f());
      if (k === '+' || k === '=') return run(() => c.actions.zoomBy(1.5));
      if (k === '-' || k === '_') return run(() => c.actions.zoomBy(1 / 1.5));
      if (k === '0') return run(() => c.actions.zoomTo(1));
      if (k === 'f' || k === 'F') return run(() => c.actions.fit());
      if (k === 'ArrowLeft') return run(() => pan(32, 0));
      if (k === 'ArrowRight') return run(() => pan(-32, 0));
      if (k === 'ArrowUp') return run(() => pan(0, 32));
      if (k === 'ArrowDown') return run(() => pan(0, -32));
    },
    children,
  };
  return render ? (
    render(props, state)
  ) : (
    <div {...(props as React.HTMLAttributes<HTMLDivElement>)} />
  );
}
