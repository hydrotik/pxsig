/**
 * The page's sections and its address (App.tsx, lazy.ts): section ids are stable (deep links and
 * the remembered section use them); the labels come from the copy.
 */
import { focusOfHash } from './diagnostics-focus';

export const TABS = [
  'overview',
  'stories',
  'integrity',
  'a11y',
  'history',
  'diagnostics',
  'help',
] as const;
export type Tab = (typeof TABS)[number];

/** A section id, or null. The sections folded into Diagnostics (diagnostics-focus.ts) land there. */
export const asTab = (v: string | null): Tab | null =>
  !v ? null : TABS.includes(v as Tab) ? (v as Tab) : focusOfHash(v) ? 'diagnostics' : null;

/** The address's fragment as parameters: a bare `#stories` reads as `tab=stories`. */
export const hashParams = (hash: string) =>
  new URLSearchParams(hash.slice(1).includes('=') ? hash.slice(1) : `tab=${hash.slice(1)}`);

/**
 * A link inside the page: a section, Review on a filter, Coverage on a component, or `react`,
 * Diagnostics › React on a function.
 */
export interface Go {
  (to: 'stories', filter?: string): void;
  (to: 'integrity', component?: string): void;
  (to: 'react', fn: string): void;
  (to: Exclude<Tab, 'stories' | 'integrity'>): void;
}
