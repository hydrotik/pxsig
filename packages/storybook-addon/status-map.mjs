/**
 * The sidebar dot and the tooltip title for a story's pxsig status (`GET /__pxsig/status`'s
 * `stories[id]`). Needs review (changed, flaky, new) is a warning, not a failure; a rejection, a
 * render error and masks that block every approval (`blocked`, pxsig 0.7.8 and later) are errors.
 * Left out by the last check (`skipped`) is Storybook's pending mark, a pulsing grey dot: neutral,
 * where `unknown` draws nothing.
 */
/** @import { StatusLevel } from './types.js' */

/** @type {Record<string, StatusLevel>} */
export const STATUS = {
  pass: 'success',
  drift: 'success',
  approved: 'success',
  flaky: 'warning',
  changed: 'warning',
  new: 'warning',
  rejected: 'error',
  error: 'error',
  skipped: 'pending',
};

/** @type {Record<string, string>} */
const STATE_TEXT = { new: 'new, no baseline yet', skipped: 'not checked by the last check' };
const BLOCKED = 'blocked by masks, no approval passes';

/** A state as the panel and tooltips say it; `blocked` adds why it cannot be approved. */
export const stateText = (/** @type {string} */ state, blocked = false) =>
  `${STATE_TEXT[state] ?? state}${blocked ? `, ${BLOCKED}` : ''}`;

/** The dot for a story: an error when masks block it, else its state's level (`unknown` when unknown). */
export const statusLevel = (/** @type {{ status: string, blocked?: boolean }} */ st) =>
  st.blocked ? 'error' : (STATUS[st.status] ?? 'unknown');

/**
 * The tooltip title and panel heading for a story: the blocked text when an entry is blocked,
 * except on an `error` or `rejected` status (that story says so, not why another entry is blocked).
 * A blocked story's status is otherwise `changed` (serve/routes.mjs `statuses`).
 */
export const statusTitle = (/** @type {{ status: string, blocked?: boolean }} */ st) =>
  `pxsig: ${stateText(st.status, !!st.blocked && st.status !== 'error' && st.status !== 'rejected')}`;
