/** Decisions and requests the page sends to the pxsig server (data.ts re-exports each one). */
import { decide } from '../link';
import { request, withProject } from './request';

/**
 * A decision's answer (server.md): `notice` says what was not kept (a reject's reason, while the
 * store's reports/ is not git-ignored or git could not say) or not restored (an undo's accepted
 * list, changed since).
 */
export interface DecisionAnswer {
  notice?: string;
  entry?: { noteKept?: false } | null;
}

// A reject's reason goes in the body only when there is one: without it the body is `{ id }`, as
// before reasons.
const withNote = (body: Record<string, string>, note?: string) =>
  withProject(note?.trim() ? { ...body, note: note.trim() } : body);

// Decisions carry the dashboard link's cookie (link.ts); without it the server refuses them, so an
// agent or a script posting to the server, or reading the page, cannot approve.
export async function reviewAction(
  action: 'approve' | 'reject' | 'unreview',
  id: string,
  note?: string
): Promise<DecisionAnswer> {
  return await decide(`/__pxsig/${action}`, withNote({ id }, note));
}

/**
 * "Mark reviewed": a person vouches for a passing baseline no person approved, as it is. `sha256`
 * names the bytes shown (the ledger's); the server refuses other ones. Writes no baseline.
 */
export async function markReviewed(id: string, sha256: string): Promise<DecisionAnswer> {
  return await decide('/__pxsig/mark-reviewed', withProject({ id, sha256 }));
}

/** `unaccept` takes `rule` (or every rule) off the entry's accepted list; `reject` takes `note`. */
export async function a11yAction(
  action: 'accept' | 'reject' | 'unreview' | 'unaccept',
  id: string,
  rule?: string,
  note?: string
): Promise<DecisionAnswer> {
  return await decide(`/__pxsig/a11y-${action}`, withNote(rule ? { id, rule } : { id }, note));
}

/** Close an open rejection after a re-check, with no decision (Dismiss reason; a person's). */
export async function dismissRejection(id: string, kind: 'visual' | 'a11y'): Promise<void> {
  await decide('/__pxsig/rejection-dismiss', withProject({ id, kind }));
}

/** `POST /__pxsig/check`'s answer, or a refusal (server.md). */
type RecheckAnswer = {
  queued?: string[];
  registered?: string[];
  skipped?: { name: string; why: string }[];
};

/** Queue entries (or stories) for a re-check on the server. Never writes a baseline. */
export async function recheck(
  ids: string[]
): Promise<{ queued: string[]; registered?: string[]; skipped?: { name: string; why: string }[] }> {
  const body = await request<RecheckAnswer>('/__pxsig/check', withProject({ ids }));
  return { queued: body.queued ?? [], registered: body.registered, skipped: body.skipped };
}

/**
 * Approve every entry of a story that waits for a decision, in one batch (a person's click; the
 * server leaves out entries that pass, did not render, or were rejected, and says why).
 */
export async function approveStory(
  story: string
): Promise<{ approved: string[]; skipped: { id: string; why: string }[]; batch: string }> {
  return (await decide('/__pxsig/approve-story', withProject({ story }))) as {
    approved: string[];
    skipped: { id: string; why: string }[];
    batch: string;
  };
}

/** `POST /__pxsig/repair`'s answer (server.md); {} when it was not JSON. */
type RepairAnswer = {
  applied?: { action: string; result: string }[];
  plan?: { steps: { action: string; ids: string[] }[] };
};

/** Run the safe repairs on the server (never writes signatures, never approves, never prunes). */
export const repairSafe = () =>
  request<RepairAnswer>('/__pxsig/repair', withProject({ apply: true }));
