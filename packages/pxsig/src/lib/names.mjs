/**
 * names.mjs — the names that become part of an entry id or choose what a capture does: a state's
 * `name` (`__<state>`), a mode's name (`@<mode>`) and a state's `action`. The id form is
 * docs/spec.md's (section 6, "Entry id"): the MCP tools that check ids (pxsig_entry, pxsig_review,
 * pxsig_rejected, pxsig_gate_report) refuse any other, and a rejection packet is not written for
 * one; an action pxsig does not know would capture the state with no interaction. Each is an
 * error: expanding stories into entries refuses it (`refuseInvalidNames`), so `pxsig manifest`
 * writes nothing, and a story registered on its own (`registerStories`) is left out, in `failed`;
 * `pxsig doctor` reports a committed manifest that holds one as `name-invalid`.
 */
import { SetupError } from './workspace/core.mjs';

/** A state or mode name: lower-case letters, digits and hyphens. */
export const NAME_RE = /^[a-z0-9-]+$/;
/** The actions the capture performs (lib/capture/entry.mjs). */
export const ACTIONS = ['hover', 'focus', 'click', 'rightclick', 'press'];

/**
 * @typedef {{ what: 'state' | 'mode' | 'action', name: string, story: string }} BadName
 */

/**
 * Each state name, mode name and action not of its form, once per kind and name, with the first
 * story that uses it. A mode counts only when it is in an entry id: any mode an entry uses, except
 * the default mode, which is in one only in a width entry (lib/manifest.mjs `keyOf`, `widthEntryId`).
 * @param {{ entries?: { id: string, story?: string | null, state?: string | null, mode?: string | null, width?: number | null, interaction?: { action?: unknown } | null }[], defaultMode?: string | null }} input
 * @returns {BadName[]}
 */
export function invalidNames({ entries = [], defaultMode = null }) {
  /** @type {Map<string, BadName>} */
  const bad = new Map();
  /** @param {BadName} b */
  const add = (b) => bad.has(`${b.what} ${b.name}`) || bad.set(`${b.what} ${b.name}`, b);
  for (const e of entries) {
    const story = e.story ?? e.id;
    if (e.state != null && !NAME_RE.test(e.state)) add({ what: 'state', name: e.state, story });
    if (e.mode != null && (e.mode !== defaultMode || e.width != null) && !NAME_RE.test(e.mode))
      add({ what: 'mode', name: e.mode, story });
    const action = e.interaction?.action;
    if (action !== undefined && !ACTIONS.includes(/** @type {string} */ (action)))
      add({
        what: 'action',
        name: typeof action === 'string' ? action : JSON.stringify(action),
        story,
      });
  }
  return [...bad.values()];
}

/**
 * One line per bad name, naming where it is and the form it needs.
 * @param {BadName[]} bad
 * @returns {string[]}
 */
export const badNameLines = (bad) =>
  bad.map((b) => {
    const at = ` (${b.story})`;
    return b.what === 'action'
      ? `action "${b.name}"${at} is not one pxsig performs, so the state would be captured with no interaction: use ${ACTIONS.join(', ')}`
      : `${b.what} name "${b.name}"${at} is not lower-case letters, digits and hyphens, so its entry ids are not of the form pxsig_entry, pxsig_review and rejection packets take`;
  });

/**
 * A SetupError naming every bad name among `entries` (`invalidNames`), so nothing is written.
 * @param {Parameters<typeof invalidNames>[0]} input
 */
export function refuseInvalidNames(input) {
  const bad = invalidNames(input);
  if (!bad.length) return;
  throw new SetupError(
    `${bad.length} ${bad.length === 1 ? 'name is' : 'names are'} not of the form pxsig expects, so no entry is written: ${badNameLines(bad).join('; ')}. Rename such states and modes (a renamed entry arrives new, for a person to approve), and fix such actions`
  );
}
