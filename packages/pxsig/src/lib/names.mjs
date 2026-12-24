/**
 * names.mjs — the names that become part of an entry id or choose what a capture does: a state's
 * `name` (`__<state>`), a mode's name (`@<mode>`) and a state's `action`. The id form is
 * docs/spec.md's (section 6, "Entry id"): the MCP tools that check ids (pxsig_entry, pxsig_review,
 * pxsig_rejected, pxsig_gate_report) refuse any other, and a rejection packet is not written for
 * one; an action pxsig does not know captures with no interaction. Each is a warning (`pxsig
 * manifest`, and `name-invalid` in `pxsig doctor`), except a state or mode name with `/`, `\` or a
 * control character: its entry id is no file name, so `pxsig manifest` refuses it
 * (lib/manifest-read.mjs).
 */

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
      ? `action "${b.name}"${at} is not one pxsig performs, so the state is captured with no interaction: use ${ACTIONS.join(', ')}`
      : `${b.what} name "${b.name}"${at} is not lower-case letters, digits and hyphens, so its entry ids are not of the form pxsig_entry, pxsig_review and rejection packets take`;
  });
