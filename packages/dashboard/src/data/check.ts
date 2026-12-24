/** The server's check runs, as its `check` events report them (data.ts re-exports these). */
import { createStore, useStore } from './store.ts';

export interface CheckActivity {
  /** Entries in the run going on now, or null. */
  running: string[] | null;
  /** The run going on counts React renders (Measure renders). */
  renders: boolean;
  /** How far the run going on is (entries rendered of all), once it reports it. */
  progress: { done: number; total: number } | null;
  /** How the last Measure renders run ended, until dismissed or the next run starts. */
  measured: { cancelled: boolean; done: number; total: number; ids: string[] } | null;
  /** The last run's error (Storybook down, a broken index), until dismissed or a run succeeds. */
  error: { message: string; setup: boolean } | null;
}

/** A `check` event's data (serve.mjs broadcasts an object). */
export type CheckEvent = {
  project?: string;
  state?: string;
  ids?: string[];
  error?: string;
  setup?: boolean;
  renders?: boolean;
  done?: number;
  total?: number;
};

const store = createStore<CheckActivity>({
  running: null,
  renders: false,
  progress: null,
  measured: null,
  error: null,
});
const idle = { running: null, renders: false, progress: null } as const;
/** `check` events noted so far: a status asked before the last one is older than it. */
let noted = 0;
export const checkEventsNoted = () => noted;

/** One `check` event, already known to be this page's project. */
export function noteCheck(d: CheckEvent) {
  noted++;
  const activity = store.get();
  const total = d.total ?? activity.progress?.total ?? activity.running?.length ?? 0;
  if (d.state === 'running')
    store.set({
      ...activity,
      running: d.ids ?? [],
      renders: !!d.renders,
      progress: null,
      ...(d.renders ? { measured: null } : {}),
    });
  else if (d.state === 'progress')
    store.set({ ...activity, progress: { done: d.done ?? 0, total: d.total ?? 0 } });
  else if (d.state === 'done' || d.state === 'cancelled')
    store.set({
      ...idle,
      measured: activity.renders
        ? {
            cancelled: d.state === 'cancelled',
            done: d.done ?? d.ids?.length ?? 0,
            total,
            ids: d.ids ?? activity.running ?? [],
          }
        : activity.measured,
      error: null,
    });
  else if (d.state === 'error')
    store.set({
      ...idle,
      measured: activity.measured,
      error: { message: d.error ?? '', setup: !!d.setup },
    });
}

/**
 * The server runs no check (its status says so, after the event stream came back): a run the page
 * still shows as going on ended while the stream was down, and its last event was lost. `asked`
 * is checkEventsNoted() when the status was asked: a `check` event since then is newer news.
 */
export function noteNoCheckRunning(asked: number) {
  if (asked !== noted) return;
  const activity = store.get();
  if (activity.running) store.set({ ...activity, ...idle });
}

export const dismissCheckError = () => store.set({ ...store.get(), error: null });
/** Forget how the last Measure renders run ended (Dismiss). */
export const dismissMeasured = () => store.set({ ...store.get(), measured: null });
export const useCheckActivity = (): CheckActivity => useStore(store);
