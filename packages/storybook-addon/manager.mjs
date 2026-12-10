/**
 * pxsig in Storybook: a "PXSIG: Visual regression" panel and sidebar status dots.
 *
 * Thin client of the pxsig server (`pxsig serve`). Where it is comes from the preset (see
 * preset.mjs): the `server` option, the running server's address, or the configured port, then
 * the default port; a `pxsig-server` key in localStorage overrides them all. A server that serves
 * another workspace is passed over (server-pick.mjs).
 * - the panel embeds the dashboard's inspector for the current story
 *   (`/report/?embed=1&story=<id>`) — one inspector, built on the design system;
 * - Check story / Check all queue renders + Rust checks on the server's warm pool;
 * - statuses come from `/__pxsig/status` and refresh on the server's event stream,
 *   so `pxsig serve --watch` re-checks an edited component and the dots update live.
 * - one server can hold several projects; the server works out which one owns a story.
 * - on a Storybook not served from this computer (deployed to dev, UAT, pre-prod) none of the
 *   above: no request to any pxsig server, no sidebar dots; the panel shows the read-only snapshot
 *   `storybook build` wrote beside it (`pxsig-snapshot.json`, see preset.mjs), or says there is none.
 *
 * Status mapping (status-map.mjs): pass / drift / approved → success · changed / flaky / new →
 * warning (needs review: an expected change is not a failure) · rejected / error, or blocked by
 * masks no approval passes → error · skipped (left out by the last check) → pending, a pulsing grey
 * dot · anything else → unknown.
 * Statuses go to Storybook's status store (`experimental_getStatusStore`, Storybook 9+).
 * Integrity (the server's ledger, lib/integrity.mjs) escalates a story: an error-severity code
 * (unregistered, never-checked, missing-baseline-image, render-error) turns its dot red, and a
 * story with no coverage at all gets one — so a gap shows without anyone opening the panel.
 */
import React from 'react';
import {
  addons,
  experimental_getStatusStore,
  types,
  useStorybookState,
} from 'storybook/manager-api';
import { AddonPanel } from 'storybook/internal/components';
import { useTheme } from 'storybook/theming';
import { buttonStyle, dashboardUrl, panelColors, themeMode } from './panel-style.mjs';
import { coalesce, createStore, postCheck, sameList } from './panel-store.mjs';
import { acceptsServer, DEFAULT_SERVER } from './server-pick.mjs';
import { stateText, statusLevel, statusTitle } from './status-map.mjs';
import {
  headerText,
  noSnapshotText,
  panelMode,
  parseSnapshot,
  SNAPSHOT_FILE,
  storyView,
} from './snapshot-view.mjs';
/** @import { CheckEvent, PanelState, ServerStatus, Snapshot, StatusLevel } from './types.js' */

const ADDON = 'pxsig';
const PANEL = `${ADDON}/panel`;
// The localStorage value joins only when it is set: every candidate is a string.
const OVERRIDE =
  (typeof window !== 'undefined' && window.localStorage?.getItem('pxsig-server')) || null;
// The addresses the preset found for this workspace, and this workspace's id (preset.mjs).
const PINNED = (typeof window !== 'undefined' && window.__PXSIG__?.servers) || [];
const WORKSPACE = (typeof window !== 'undefined' && window.__PXSIG__?.workspaceId) || null;
const CANDIDATES = [...new Set([...(OVERRIDE ? [OVERRIDE] : []), ...PINNED, DEFAULT_SERVER])];
let SERVER = CANDIDATES[0];
// A Storybook not served from this computer (a deployed one) makes no request to any pxsig server:
// the panel reads the read-only snapshot its build wrote beside it (snapshot-view.mjs).
const MODE =
  typeof window === 'undefined'
    ? 'live'
    : panelMode({
        hostname: window.location.hostname,
        override: OVERRIDE,
      });
/**
 * The first candidate that answers; kept until it stops answering.
 * @returns {Promise<ServerStatus>}
 */
async function status() {
  for (const url of [SERVER, ...CANDIDATES.filter((c) => c !== SERVER)]) {
    try {
      const r = await fetch(`${url}/__pxsig/status`, { signal: AbortSignal.timeout(1500) });
      if (!r.ok) continue;
      // The pxsig server's `GET /__pxsig/status` answer (docs/server.md).
      const s = /** @type {ServerStatus} */ (await r.json());
      // Another workspace's server (on the default port, say): not this Storybook's.
      if (!acceptsServer(s, { url, workspaceId: WORKSPACE, pinned: PINNED, override: OVERRIDE }))
        continue;
      SERVER = url;
      return s;
    } catch {
      // try the next candidate
    }
  }
  throw new Error('no pxsig server');
}
/** @type {Record<string, StatusLevel>} */
const SEV = { error: 'error', warn: 'warning', info: 'success' };
const statusStore = experimental_getStatusStore(ADDON);
const codesText = (/** @type {Record<string, number> | undefined} */ codes) =>
  Object.entries(codes ?? {})
    .filter(([c]) => !['drift', 'ok'].includes(c))
    .map(([c, n]) => `${n} ${c}`)
    .join(', ');

// One shared connection: the panel reads the same store the status updater writes (panel-store.mjs:
// an update that changes nothing re-renders nothing).
/** @type {PanelState} */
const initial = { up: false, running: false, stories: {}, integrity: {}, integritySummary: null };
const store = createStore(initial);

addons.register(ADDON, () => {
  /** The status list last given to the status store (its JSON). */
  /** @type {string | null} */
  let shown = null;
  const refresh = async () => {
    try {
      const s = await status();
      store.update({
        up: true,
        running: s.running,
        stories: s.stories,
        integrity: s.integrity ?? {},
        integritySummary: s.integritySummary ?? null,
      });
      const state = store.get();
      /** @type {Record<string, { status: StatusLevel, title: string, description: string }>} */
      const update = {};
      for (const [id, st] of Object.entries(s.stories)) {
        update[id] = {
          status: statusLevel(st),
          title: statusTitle(st),
          description: st.entries
            .map(
              (e) =>
                `${e.mode}: ${stateText(e.state, e.blocked)}${e.ssim != null ? ` · ssim ${e.ssim}` : ''}`
            )
            .join('\n'),
        };
      }
      for (const [id, ig] of Object.entries(state.integrity)) {
        if (ig.severity !== 'error' && update[id]) continue;
        if (ig.severity === 'info' && !update[id]) continue;
        update[id] = {
          status: SEV[ig.severity] ?? 'unknown',
          title: `pxsig integrity: ${ig.status}`,
          description: `${codesText(ig.codes)}${update[id] ? `\n${update[id].description}` : ''}`,
        };
      }
      /** @type {Parameters<typeof statusStore.set>[0]} */
      const list = Object.entries(update).map(([storyId, u]) => ({
        storyId,
        typeId: ADDON,
        value: /** @type {const} */ (`status-value:${u.status}`),
        title: u.title,
        description: u.description,
      }));
      const { same, key } = sameList(list, shown);
      if (same) return;
      shown = key;
      // Replace, not merge: a story the server no longer reports loses its dot.
      statusStore.unset();
      statusStore.set(list);
    } catch {
      store.update({ up: false });
    }
  };
  // The server sends hello, data, review and integrity together: one fetch for the lot.
  const scheduleRefresh = coalesce(refresh);
  /** @type {EventSource | null} */
  let es = null;
  const connect = () => {
    try {
      es = new EventSource(`${SERVER}/__pxsig/events`);
      for (const name of ['hello', 'data', 'review', 'integrity'])
        es.addEventListener(name, scheduleRefresh);
      es.addEventListener('check', (/** @type {MessageEvent<string>} */ e) => {
        // The server's `check` event (docs/server.md).
        const d = /** @type {CheckEvent} */ (JSON.parse(e.data));
        store.update({ running: d.state === 'running', last: d });
      });
      es.onerror = () => {
        // The handler of the source just opened: es is that source.
        /** @type {EventSource} */ (es).close();
        store.update({ up: false });
        setTimeout(connect, 5000);
      };
    } catch {
      setTimeout(connect, 5000);
    }
  };
  if (MODE === 'live') {
    scheduleRefresh();
    connect();
  }

  addons.add(PANEL, {
    type: types.PANEL,
    title: 'PXSIG: Visual regression',
    paramKey: 'pxsig',
    render: ({ active }) =>
      React.createElement(
        AddonPanel,
        // The panel goes in as createElement's third argument (React's types want it in props).
        /** @type {{ active: boolean, children: React.ReactElement }} */ ({ active: !!active }),
        React.createElement(MODE === 'live' ? Panel : SnapshotPanel)
      ),
  });
});

const h = React.createElement;

function Panel() {
  const { storyId } = useStorybookState();
  // Storybook's theme: the buttons follow it, and the inspector and dashboard open in its mode.
  const theme = useTheme();
  const mode = themeMode(theme);
  const colors = panelColors(theme);
  /**
   * @param {string} label
   * @param {() => void} onClick
   * @param {boolean} [disabled]
   */
  const btn = (label, onClick, disabled) =>
    h('button', { type: 'button', onClick, disabled, style: buttonStyle(theme, disabled) }, label);
  const state = React.useSyncExternalStore(store.subscribe, store.get);
  // Why the last Check story / Check all did not start (null: it did, or none was asked for).
  const [failed, setFailed] = React.useState(/** @type {string | null} */ (null));
  const post = (/** @type {{ story?: string, all?: boolean }} */ body) => {
    setFailed(null);
    void postCheck(SERVER, body).then(setFailed);
  };
  const st = state.stories[storyId];
  const ig = state.integrity[storyId];
  /** A live region (role status: polite) laid out like the row's other items. */
  /** @type {React.CSSProperties} */
  const live = { display: 'inline-flex', gap: 8, alignItems: 'center' };
  if (!state.up)
    return h(
      'div',
      {
        style: {
          padding: 16,
          fontSize: 13,
          lineHeight: 1.6,
          color: colors.text,
          background: colors.background,
        },
      },
      h('strong', null, 'The pxsig server is not running.'),
      h('div', null, 'Start it from the repo root, then this panel connects on its own:'),
      h('code', { style: { display: 'block', marginTop: 8 } }, 'npx pxsig serve --watch')
    );
  return h(
    'div',
    {
      style: {
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        color: colors.text,
        // Its own background: the text colour holds its contrast wherever the panel is drawn.
        background: colors.background,
      },
    },
    h(
      'div',
      {
        style: {
          display: 'flex',
          gap: 8,
          alignItems: 'center',
          padding: '6px 10px',
          borderBottom: `1px solid ${colors.border}`,
          fontSize: 12,
        },
      },
      // The status line is read out when it changes (and, below, what a check is doing).
      h(
        'span',
        { role: 'status', style: live },
        h('strong', null, st ? statusTitle(st) : 'pxsig: no result yet'),
        st
          ? h(
              'span',
              { style: { opacity: 0.7 } },
              st.entries.map((e) => `${e.mode} ${stateText(e.state, e.blocked)}`).join(' · ')
            )
          : null
      ),
      ig && ig.status !== 'ok'
        ? h(
            'span',
            {
              title: codesText(ig.codes),
              style: {
                padding: '1px 6px',
                borderRadius: 3,
                fontSize: 11,
                color: ig.severity === 'error' ? '#fff' : 'inherit',
                background:
                  ig.severity === 'error'
                    ? '#c62828'
                    : ig.severity === 'warn'
                      ? 'rgba(240,160,0,.25)'
                      : 'rgba(128,128,128,.2)',
              },
            },
            `integrity: ${ig.status}${codesText(ig.codes) ? ` (${codesText(ig.codes)})` : ''}`
          )
        : null,
      h('span', { style: { flex: 1 } }),
      h(
        'span',
        { role: 'status', style: live },
        state.running ? h('span', { style: { opacity: 0.7 } }, 'Checking…') : null,
        failed ? h('span', null, failed) : null
      ),
      btn('Check story', () => post({ story: storyId }), state.running),
      btn('Check all', () => post({ all: true }), state.running),
      btn('Open dashboard', () =>
        window.open(
          dashboardUrl(
            SERVER,
            {
              project: st?.project ?? null,
              story: storyId,
              hash: `inspect=${encodeURIComponent(st?.entries[0]?.id ?? storyId)}`,
            },
            mode
          ),
          '_blank',
          'noopener'
        )
      )
    ),
    h('iframe', {
      key: `${storyId}:${mode}`,
      title: 'pxsig inspector',
      src: dashboardUrl(SERVER, { embed: 1, story: storyId }, mode),
      style: { flex: 1, minHeight: 0, border: 0, width: '100%' },
    })
  );
}

/** The snapshot beside this Storybook, fetched once, when the panel first shows: null when absent. */
/** @type {Promise<Snapshot | null> | null} */
let snapshotLoad = null;
const loadSnapshot = () =>
  (snapshotLoad ??= fetch(new URL(SNAPSHOT_FILE, document.baseURI), { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then(parseSnapshot)
    .catch(() => null));

function SnapshotPanel() {
  const { storyId } = useStorybookState();
  const colors = panelColors(useTheme());
  const [snap, setSnap] = React.useState(/** @type {Snapshot | null | undefined} */ (undefined));
  React.useEffect(() => {
    void loadSnapshot().then(setSnap);
  }, []);
  const box = (/** @type {React.ReactNode[]} */ ...children) =>
    h(
      'div',
      {
        style: {
          padding: 16,
          fontSize: 13,
          lineHeight: 1.6,
          color: colors.text,
          background: colors.background,
          overflow: 'auto',
        },
      },
      ...children
    );
  if (snap === undefined) return box(h('span', { style: { opacity: 0.7 } }, 'Loading…'));
  if (!snap) {
    const t = noSnapshotText(window.location.host);
    return box(h('strong', null, t.title), h('div', null, t.body));
  }
  const view = storyView(snap, storyId);
  /** @type {React.CSSProperties} */
  const cell = {
    padding: '4px 10px 4px 0',
    borderBottom: `1px solid ${colors.border}`,
    textAlign: 'left',
    verticalAlign: 'top',
  };
  /**
   * @param {[string, string][]} cols
   * @param {Record<string, string | number>[]} rows
   */
  const table = (cols, rows) =>
    h(
      'table',
      { style: { borderCollapse: 'collapse', width: '100%', fontSize: 12, marginBottom: 16 } },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          ...cols.map(([, label]) => h('th', { style: { ...cell, fontWeight: 600 } }, label))
        )
      ),
      h(
        'tbody',
        null,
        ...rows.map((r) =>
          h('tr', null, ...cols.map(([k]) => h('td', { style: cell }, String(r[k] ?? ''))))
        )
      )
    );
  return box(
    h('div', { style: { fontSize: 12, opacity: 0.7, marginBottom: 12 } }, headerText(snap)),
    ...(view
      ? [
          h('strong', null, 'Coverage'),
          table(
            [
              ['mode', 'Mode'],
              ['baseline', 'Baseline'],
              ['last', 'Last change'],
              ['pr', 'PR'],
              ['change', 'Change'],
              ['env', 'Environment'],
              ['a11y', 'Accessibility'],
            ],
            view.entries
          ),
          h('strong', null, 'History'),
          view.history.length
            ? table(
                [
                  ['at', 'Date'],
                  ['event', 'Event'],
                  ['pr', 'PR'],
                  ['change', 'Change'],
                  ['entries', 'Entries'],
                ],
                view.history
              )
            : h('div', null, 'Nothing logged.'),
        ]
      : [h('div', null, 'No visual baseline for this story.')])
  );
}
