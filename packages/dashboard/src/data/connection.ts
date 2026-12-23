/**
 * The page's live connection while it is served (data.ts `useData`): the first fetch, then a
 * refetch (or a decision applied in place) on each server event. Its I/O is passed in, so a test
 * runs it in Node (test/connection.test.mjs).
 *
 * The browser's EventSource reconnects on its own, but the server replays nothing: the events sent
 * while the stream was down are lost. So each `hello` after the first fetches the data again and
 * calls `reconnected`, for what else the page holds from the server (whether it can approve, a
 * check it shows as running).
 */
import { applyReviewEvent, type ReviewEvent } from './live.ts';
import { normalizeData } from './normalize.ts';
import type { CheckEvent } from './check.ts';
import type { ReactEvent } from './react.ts';
import type { Data } from './types.ts';

/** What the connection needs of an EventSource. */
export interface EventStream {
  addEventListener(type: string, listener: (e: MessageEvent<string>) => void): void;
  onerror: ((e: Event) => void) | null;
  close(): void;
}

export interface Wiring {
  /** The data on the page before the first fetch (inlined), which a decision is applied to. */
  initial: Data | null;
  fetchData(): Promise<Data>;
  /** The server's event stream (`/__pxsig/events`); throws when there is none. */
  events(): EventStream;
  /** The project in view: an event naming another project is not this page's. */
  project(): string | null;
  setData(d: Data): void;
  setError(e: string | null): void;
  setLive(live: boolean): void;
  check(d: CheckEvent): void;
  react(d: ReactEvent): void;
  /** The stream came back after it dropped (the data is fetched again too). */
  reconnected(): void;
}

/** Connects; returns the cleanup. */
export function connect(w: Wiring): () => void {
  let alive = true;
  // One fetch in flight and at most one waiting: a burst of events costs two fetches, not one each.
  let fetching = false;
  let again = false;
  // The data on the page, which a decision's event is applied to.
  let latest = w.initial;
  const show = (d: Data) => {
    latest = d;
    w.setData(d);
  };
  const load = (): void => {
    if (fetching) {
      again = true;
      return;
    }
    fetching = true;
    w.fetchData()
      .then((d) => alive && (show(d), w.setError(null)))
      // fetchData rejects with an Error (its own, fetch's or normalizeData's).
      .catch((e: Error) => alive && w.setError(String(e.message ?? e)))
      .finally(() => {
        fetching = false;
        if (again && alive) {
          again = false;
          load();
        }
      });
  };
  load();
  // An event's data is the JSON object the server broadcast (serve.mjs), naming its project.
  const parse = <T = ReviewEvent>(e: MessageEvent<string>): T | null => {
    try {
      return JSON.parse(e.data) as T | null;
    } catch {
      return null;
    }
  };
  // Events name their project; another project's results don't concern this page.
  const ours = (ev: { project?: string } | null) => {
    const p = w.project();
    return !ev?.project || !p || ev.project === p;
  };
  const mine = (e: MessageEvent<string>) => {
    if (ours(parse(e))) load();
  };
  // A decision carries what it changed: applied in place, unless a fetch is under way (its
  // answer may predate the decision, so another follows it) or the page cannot apply it.
  const decided = (e: MessageEvent<string>) => {
    const ev = parse(e);
    if (!ours(ev)) return;
    const next = ev && !fetching && latest ? applyReviewEvent(latest, ev) : null;
    if (next) show(normalizeData(next));
    else load();
  };
  let es: EventStream | null = null;
  let hellos = 0;
  try {
    es = w.events();
    es.addEventListener('hello', () => {
      w.setLive(true);
      if (hellos++ === 0) return;
      load();
      w.reconnected();
    });
    es.addEventListener('data', mine);
    es.addEventListener('review', decided);
    es.addEventListener('integrity', mine);
    // An open rejection opened, changed (its packet written, a check since) or closed.
    es.addEventListener('rejection', mine);
    // Check runs: shown while they run, and their errors (Storybook down) reach the page.
    es.addEventListener('check', (e) => {
      const d = parse<CheckEvent>(e);
      if (d && ours(d)) w.check(d);
    });
    // The React analysis' progress and end (serve/react.mjs).
    es.addEventListener('react', (e) => {
      const d = parse<ReactEvent>(e);
      if (d && ours(d)) w.react(d);
    });
    es.onerror = () => w.setLive(false);
  } catch {
    /* no live updates */
  }
  return () => {
    alive = false;
    es?.close();
  };
}
