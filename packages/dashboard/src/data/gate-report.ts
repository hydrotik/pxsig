/**
 * The inspector's Report to pxsig (inspector/GateReport.tsx) through the server (server.md): the
 * self-check, the entry re-rendered on this machine and judged (a dry re-render: no result or
 * decision changes), then the report itself. Neither
 * decides anything, so a read-only page (no dashboard link) may prepare one. Nothing here posts
 * anything anywhere but this pxsig server.
 */
import { request, scope, withProject } from './request';

/** What the report's options ask for (`GET /__pxsig/gate-report`). */
export interface GateReportOptions {
  full: boolean;
  keepId: boolean;
  noImage: boolean;
}

/** `GET /__pxsig/gate-report`'s answer: the text, the link, the image as a PNG data URL. */
export interface GateReportAnswer {
  text: string;
  url: string;
  /** The form's fields cut to fit the link. */
  trimmed: string[];
  /** A PNG data URL; null for an image-free report. */
  image: string | null;
  facts: { image: { width: number; height: number } | null };
}

/** `POST /__pxsig/gate-report/self-check`'s answer. */
export interface SelfCheck {
  state: 'differs' | 'passes' | 'error' | 'not-checked';
  reasons?: string[];
  error?: string;
}

/** Re-render and check `id` on this machine; resolves when its run has ended. */
export const selfCheck = (id: string) =>
  request<SelfCheck>('/__pxsig/gate-report/self-check', withProject({ id }), (a) => !!a.state);

/** The gate report of `id` with the options; nothing is written. */
export async function gateReport(id: string, o: GateReportOptions): Promise<GateReportAnswer> {
  const q = new URLSearchParams(scope().slice(1));
  q.set('id', id);
  if (o.full) q.set('full', '1');
  if (o.keepId) q.set('keepId', '1');
  if (o.noImage) q.set('noImage', '1');
  // A refusal (409: nothing to report) is thrown.
  return request<GateReportAnswer>(
    `/__pxsig/gate-report?${q}`,
    undefined,
    (a) => typeof a.text === 'string'
  );
}
