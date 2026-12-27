/** The diff viewer's controls (DiffViewer.tsx): the mode group and the zoom controls. */
import React from 'react';
import { type ClassName, cls, type Render, useDiffViewer, useViewerState } from './context';
import type { DiffMode } from './types';
import { useZoomState } from './zoom-state';

export interface ModeGroupState {
  mode: DiffMode;
  modes: readonly DiffMode[];
  setMode: (mode: DiffMode) => void;
}
export interface ModeGroupProps {
  label: string;
  /** Each mode's visible label. Default: the mode's name. */
  labels?: Partial<Record<DiffMode, React.ReactNode>>;
  className?: ClassName<ModeGroupState>;
  itemClassName?: ClassName<{ mode: DiffMode; checked: boolean }>;
  render?: Render<ModeGroupState>;
}
/**
 * The view mode as a radio group: one tab stop, arrow keys move and select, Home / End jump.
 * `render` replaces the whole group (for a design system's own segmented control) and receives
 * the state with its setter.
 */
export function ModeGroup({ label, labels, className, itemClassName, render }: ModeGroupProps) {
  const c = useDiffViewer();
  const state: ModeGroupState = { mode: c.mode, modes: c.modes, setMode: c.setMode };
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const move = (to: number) => {
    const i = (to + c.modes.length) % c.modes.length;
    c.setMode(c.modes[i]);
    refs.current[i]?.focus();
  };
  const props = { role: 'radiogroup', 'aria-label': label, className: cls(className, state) };
  if (render) return render(props, state);
  const at = c.modes.indexOf(c.mode);
  return (
    <div {...props}>
      {c.modes.map((m, i) => (
        <button
          key={m}
          ref={(el) => void (refs.current[i] = el)}
          type="button"
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a segment: a radio input has no content label
          role="radio"
          aria-checked={m === c.mode}
          tabIndex={m === c.mode ? 0 : -1}
          data-mode={m}
          {...(m === c.mode ? { 'data-checked': '' } : {})}
          className={cls(itemClassName, { mode: m, checked: m === c.mode })}
          onClick={() => c.setMode(m)}
          onKeyDown={(e) => {
            const k = e.key;
            if (k === 'ArrowRight' || k === 'ArrowDown') move(at + 1);
            else if (k === 'ArrowLeft' || k === 'ArrowUp') move(at - 1);
            else if (k === 'Home') move(0);
            else if (k === 'End') move(c.modes.length - 1);
            else return;
            e.preventDefault();
          }}
        >
          {labels?.[m] ?? m}
        </button>
      ))}
    </div>
  );
}

// --- ZoomControls --------------------------------------------------------------------------------

export interface ZoomState {
  zoom: number;
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  actual: () => void;
}
export interface ZoomControlsProps {
  /** Accessible names and visible text. */
  labels?: { group?: string; zoomIn?: string; zoomOut?: string; fit?: string; actual?: string };
  /** The zoom step. Default 1.5. */
  step?: number;
  className?: ClassName<ZoomState>;
  render?: Render<ZoomState>;
}
/** Zoom out, the zoom level (announced politely), zoom in, fit, actual size. */
export function ZoomControls({ labels = {}, step = 1.5, className, render }: ZoomControlsProps) {
  const c = useDiffViewer();
  const zoom = useViewerState((s) => s.zoom);
  const state = useZoomState(zoom, c.actions, step);
  const props = {
    role: 'group',
    'aria-label': labels.group ?? 'Zoom',
    className: cls(className, state),
  };
  if (render) return render(props, state);
  return (
    <div {...props}>
      <button type="button" aria-label={labels.zoomOut ?? 'Zoom out'} onClick={state.zoomOut}>
        −
      </button>
      <output aria-live="polite">{Math.round(zoom * 100)}%</output>
      <button type="button" aria-label={labels.zoomIn ?? 'Zoom in'} onClick={state.zoomIn}>
        +
      </button>
      <button type="button" onClick={state.fit}>
        {labels.fit ?? 'Fit'}
      </button>
      <button type="button" onClick={state.actual}>
        {labels.actual ?? '1:1'}
      </button>
    </div>
  );
}
