/**
 * The inspector's shortcuts (Inspector.tsx): on the window in the dialog; on the panel when
 * embedded, on the element the caller gives `keysOn` as its ref. None fires while a field has focus. R
 * calls `act('reject')`, which opens the reason's row unless the project rejects at once.
 */
import React from 'react';
import type { DiffViewerActions } from '../diff-viewer';
import { MODES } from './prefs';
import type { Mode } from './Stage';

/** Where a key is text: a text input, a textarea, a select, an editable element. */
const TYPING =
  'input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"]), textarea, select, [contenteditable="true"]';

export function useInspectorKeys({
  embedded,
  setMode,
  stage,
  stepRegion,
  step,
  canReview,
  busy,
  open,
  act,
  originals,
  setOriginals,
  blocked,
}: {
  embedded: boolean;
  setMode: (mode: Mode) => void;
  stage: React.RefObject<DiffViewerActions | null>;
  stepRegion: (d: number) => unknown;
  step: (d: number) => void;
  canReview: boolean;
  busy: boolean;
  /** Which decisions the entry's buttons offer (decision-rules.ts): A and R do no more. */
  open: { approve: boolean; reject: boolean } | null;
  act: (action: 'approve' | 'reject') => unknown;
  originals: boolean;
  setOriginals: (on: boolean) => void;
  /** The summary screen takes no shortcuts (A would re-approve the last entry). */
  blocked: boolean;
}) {
  const onKey = (
    e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'altKey' | 'key' | 'target' | 'preventDefault'>
  ) => {
    if (blocked || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement;
    // While a dialog over the inspector is open (Report to pxsig), A and R decide nothing.
    if (document.querySelector('[data-own-keys]')) return;
    // Typing in a text field (the reason's) is text: A and R in it decide nothing, in the dialog
    // and in the Storybook panel alike. A switch or a checkbox in the panel still takes the keys.
    if (t instanceof HTMLElement && t.closest(TYPING)) return;
    if (t.closest('[role="slider"]') && e.key.startsWith('Arrow')) return;
    const k = e.key;
    const run = (f: () => void) => (e.preventDefault(), f());
    if (k >= '1' && k <= '5') return run(() => setMode(MODES[Number(k) - 1]));
    if (k === 'f' || k === 'F') return run(() => stage.current?.fit());
    if (k === '0') return run(() => stage.current?.zoomTo(1));
    if (k === '+' || k === '=') return run(() => stage.current?.zoomBy(1.5));
    if (k === '-' || k === '_') return run(() => stage.current?.zoomBy(1 / 1.5));
    if (k === 'n') return run(() => stepRegion(1));
    if (k === 'N') return run(() => stepRegion(-1));
    if (k === 'o' || k === 'O') return run(() => setOriginals(!originals));
    if (k === 'ArrowRight' || k === 'j') return run(() => step(1));
    if (k === 'ArrowLeft' || k === 'k') return run(() => step(-1));
    if ((k === 'a' || k === 'A') && canReview && !busy && open?.approve)
      return run(() => act('approve'));
    if ((k === 'r' || k === 'R') && canReview && !busy && open?.reject)
      return run(() => act('reject'));
  };
  // In the dialog the shortcuts listen on the window: a button that disappears after a click
  // (Undo, Approve) drops focus to the page, and a listener on the inspector would miss them.
  // The window listener calls the handler of the last render.
  const onWindowKey = React.useEffectEvent(onKey);
  // Embedded (the Storybook panel) they listen on the inspector's own element, set by `keysOn`.
  const [panel, keysOn] = React.useState<HTMLElement | null>(null);
  React.useEffect(() => {
    if (!panel) return;
    const h = (e: KeyboardEvent) => onWindowKey(e);
    panel.addEventListener('keydown', h);
    return () => panel.removeEventListener('keydown', h);
  }, [panel]);
  React.useEffect(() => {
    if (embedded) return;
    const h = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        e.target.closest('input, textarea, select, [contenteditable="true"]')
      )
        return;
      onWindowKey(e);
    };
    // Capture phase: controls inside the dialog stop some keys from bubbling.
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [embedded]);
  return { keysOn };
}
