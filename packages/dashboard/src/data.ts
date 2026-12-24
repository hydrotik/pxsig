/**
 * Report data: inlined as `window.PXSIG` when the page is opened from disk, or
 * fetched from the pxsig server (`/__pxsig/data?project=`) and kept fresh over SSE when served.
 */
import React from 'react';
import { t } from './copy';
import { refreshStatus } from './link';
import { currentProject, query, request, scope, served, setCurrentProject } from './data/request';
import { nameFirstProject } from './data/projects';
import { checkEventsNoted, noteCheck, noteNoCheckRunning } from './data/check';
import { connect } from './data/connection';
import { normalizeData } from './data/normalize';
import { noteReact } from './data/react';
import type { Data } from './data/types';

export type {
  Metrics,
  DetailResult,
  Region,
  A11yViolation,
  MaskRecord,
  Row,
  CheckReport,
  ScenarioRow,
  Scenario,
  ScenarioReport,
  CalibrationRule,
  CalibrationReport,
  DetailCandidate,
  DetailCalibrationReport,
  BenchReport,
  HistoryRun,
  ReviewEntry,
  A11yDecision,
  Rejection,
  IntegrityIssue,
  IntegrityEntry,
  IntegrityComponent,
  IntegrityLedger,
  RepairSummary,
  Data,
} from './data/types';
export type {
  ReactAlert,
  ReactData,
  ReactDiagnostic,
  ReactFunction,
  ReactReport,
  ReactSide,
  ReactSummary,
  RenderCounts,
} from './data/react-types';
export {
  analyseReact,
  cancelCheck,
  dismissReact,
  measureRenders,
  skipReact,
  useReactActivity,
  type ReactActivity,
} from './data/react';
export { served } from './data/request';
export { normalizeData } from './data/normalize';
export {
  dismissCheckError,
  dismissMeasured,
  useCheckActivity,
  type CheckActivity,
} from './data/check';
export {
  gateReport,
  selfCheck,
  type GateReportAnswer,
  type GateReportOptions,
  type SelfCheck,
} from './data/gate-report';
export { useProjects, type ProjectInfo } from './data/projects';
export {
  reviewAction,
  markReviewed,
  a11yAction,
  dismissRejection,
  recheck,
  approveStory,
  repairSafe,
  type DecisionAnswer,
} from './data/actions';
export {
  integrityOf,
  rowsWithPending,
  pathsFor,
  fmt,
  reviewQueue,
  decisionOf,
  componentOf,
  statusOf,
  type Queue,
} from './data/select';
export { drifts } from './data/drift';

/** Suite keys in display order: `default` first, the rest by name. */
export function suiteKeys(m: Record<string, unknown> | null | undefined): string[] {
  return Object.keys(m ?? {}).sort((a, b) =>
    a === 'default' ? -1 : b === 'default' ? 1 : a.localeCompare(b)
  );
}
/** A suite's display name: the report's own title, else the key (`default` → General sample). */
export function suiteTitle(
  key: string,
  rep?: { suite?: { title?: string } | null } | null
): string {
  return rep?.suite?.title ?? (key === 'default' ? t('diagnostics.scenario.defaultSuite') : key);
}

async function fetchData(): Promise<Data> {
  // Neither a project nor a story named: with several projects, the first one (data/projects.ts).
  if (!currentProject && !query.get('story')) await nameFirstProject();
  // The report data, or a refusal's `error` thrown (server.md).
  const body = await request<Partial<Data>>(`/__pxsig/data${scope()}`);
  setCurrentProject(body.project ?? currentProject);
  // An ok answer is the report data; normalizeData fills in what an older or partial one lacks.
  return normalizeData(body as Data);
}

/** Show another project: the URL carries it, so a reload or a shared link keeps it. */
export function switchProject(name: string) {
  const q = new URLSearchParams(location.search);
  q.set('project', name);
  q.delete('story');
  location.search = q.toString();
}

/** The report data, refetched whenever the server says a producer wrote new results. */
export function useData(): { data: Data | null; error: string | null; live: boolean } {
  const [data, setData] = React.useState<Data | null>(
    window.PXSIG ? normalizeData(window.PXSIG) : null
  );
  const [error, setError] = React.useState<string | null>(null);
  const [live, setLive] = React.useState(false);
  React.useEffect(
    () =>
      served
        ? connect({
            initial: window.PXSIG ? normalizeData(window.PXSIG) : null,
            fetchData,
            events: () => new EventSource('/__pxsig/events'),
            project: () => currentProject,
            setData,
            // A page with inlined data keeps showing it when a fetch fails.
            setError: (e) => (e === null || !window.PXSIG) && setError(e),
            setLive,
            check: noteCheck,
            react: noteReact,
            // A restarted server has lost the dashboard link's session, and the last event of a
            // check may have been sent while the stream was down: the status says if one runs.
            reconnected: () => {
              const asked = checkEventsNoted();
              void refreshStatus().then((s) => s?.running === false && noteNoCheckRunning(asked));
            },
          })
        : undefined,
    []
  );
  return { data, error, live };
}
