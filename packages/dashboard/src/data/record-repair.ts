/**
 * "Repair baseline records" (server.md): the plan, and the repair a person confirms, then a
 * re-check of the repaired entries so their verdicts follow the new records.
 */
import React from 'react';
import { decide } from '../link';
import { recheck } from './actions';
import { type Refusal, scope, withProject } from './request';

/** One mismatched entry of the plan: `file` is its baseline's sha256 when listed. */
export interface RecordRepairItem {
  id: string;
  file: string | null;
  record: string;
  image: string;
  why?: string;
  reasons?: string[];
}

/** `GET /__pxsig/record-repair-plan`'s plan. */
export interface RecordRepairPlan {
  createdAt: string;
  checked: number;
  mismatched: number;
  eligible: RecordRepairItem[];
  ineligible: RecordRepairItem[];
}

/** The repair's answer. */
export interface RecordRepairAnswer {
  batch: string | null;
  repaired: string[];
  notWritten: { id: string; why: string }[];
}

/** The plan, read now (reads only). */
export async function recordRepairPlan(): Promise<RecordRepairPlan> {
  const r = await fetch(`/__pxsig/record-repair-plan${scope()}`);
  // The plan, or a refusal; a body that is not JSON reads as {}.
  const body = await (r.json() as Promise<{ plan?: RecordRepairPlan } & Refusal>).catch(
    (): { plan?: RecordRepairPlan } & Refusal => ({})
  );
  if (!r.ok || !body.plan) throw new Error(body.error || r.statusText);
  return body.plan;
}

/**
 * Repair the listed eligible entries: a decision, with the dashboard link's cookie. The server
 * writes only those still eligible with the bytes they had when listed.
 */
export async function repairRecords(items: RecordRepairItem[]): Promise<RecordRepairAnswer> {
  return (await decide(
    '/__pxsig/record-repair',
    withProject({ items: items.map((x) => ({ id: x.id, file: x.file })) })
  )) as unknown as RecordRepairAnswer;
}

/** What a repair did: the server's answer and the entries queued for a re-check. */
export interface RecordRepairDone extends RecordRepairAnswer {
  rechecking: number;
  /** Why the re-check was not queued, when it was not. */
  recheckFailed?: string;
}

/**
 * Repair the listed eligible entries, then queue a re-check of the repaired ones (never writes a
 * baseline): their verdicts came from a check against the records just replaced.
 */
export async function repairAndRecheck(items: RecordRepairItem[]): Promise<RecordRepairDone> {
  const r = await repairRecords(items);
  if (!r.repaired.length) return { ...r, rechecking: 0 };
  try {
    return { ...r, rechecking: (await recheck(r.repaired)).queued.length };
  } catch (e) {
    return { ...r, rechecking: 0, recheckFailed: (e as Error).message };
  }
}

/**
 * The plan while `active` (Review Stories on "Records to repair"), read when it turns on and on
 * `reload`; `error` when it could not be read.
 */
export function useRecordRepairPlan(active: boolean) {
  const [plan, setPlan] = React.useState<RecordRepairPlan | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [asked, setAsked] = React.useState(0);
  React.useEffect(() => {
    if (!active) return;
    let live = true;
    recordRepairPlan()
      .then((p) => live && (setPlan(p), setError(null)))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [active, asked]);
  const reload = React.useCallback(() => setAsked((n) => n + 1), []);
  return { plan: active ? plan : null, error: active ? error : null, reload };
}
