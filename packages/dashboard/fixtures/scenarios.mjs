/// <reference types="node" />
/**
 * scenarios.mjs — sample data for the dashboard: what `/__pxsig/data` would return, as named
 * scenarios. The flows tests (test/flows.test.mjs) and `pxsig dashboard check` share it, so every
 * screen the check renders is one the tests exercise. pxsig's test/dashboard-fixtures.test.mjs
 * holds every field set here to a real `/__pxsig/data` answer: one the server stops sending, or
 * sends as another type, fails there.
 *
 * Neutral names (`demo`, `ui-button--…`) and fixed timestamps: two runs give the same JSON. No
 * project data, no store, no images (the check generates its images at run time).
 *
 * @typedef {{ code: string, severity: string, reason: string }} FixtureIssue
 * @typedef {{ id: string, story: string, mode: string, state: string | null, pass: boolean, metrics: Record<string, number> | null, reasons: string[], checkedAt: string, error?: string, [key: string]: unknown }} FixtureRow
 *   a check row; `extra` may set any other field
 */

/**
 * `T` with the keys `K` also allowed to be null (the `empty` scenario has no check and no ledger).
 * @template T
 * @template {keyof T} K
 * @typedef {Omit<T, K> & { [P in K]: T[P] | null }} Nullable
 */

import { REACT_EVENTS, REACT_SCENARIOS } from './react.mjs';
import { MASK_SCENARIOS } from './masks.mjs';
import { RUNTIME_SCENARIOS } from './runtime.mjs';
import { TEXT_SCENARIOS } from './text.mjs';
import { REAL_SHAPED_SCENARIOS } from './real-shaped.mjs';
import { SCENARIO_SUITE_SCENARIOS } from './scenario-suites.mjs';

export { gateFacts, selfCheckOf } from './gate-report.mjs';

export const AT = '2026-10-24T10:00:00.000Z';

// --- builders -----------------------------------------------------------------------------------

/** @param {string} id @param {Record<string, unknown>} [extra] @returns {FixtureRow} */
export const row = (id, extra = {}) => ({
  id,
  story: id.replace(/(__[^@]+)?(@.+)?$/, ''),
  mode: id.includes('@light') ? 'light' : 'dark',
  state: null,
  pass: true,
  metrics: { ssim: 1, changedCells: 0 },
  reasons: [],
  checkedAt: AT,
  ...extra,
});
export const changed = {
  pass: false,
  changed: true,
  metrics: { ssim: 0.8, changedCells: 12, changedCellsPct: 3, grid: 64 },
  reasons: ['ssim 0.8 < min 0.99'],
};
/** @param {string} id @param {FixtureIssue[]} [issues] */
export const entry = (id, issues = []) => ({
  id,
  story: id.replace(/(__[^@]+)?(@.+)?$/, ''),
  component: 'Button',
  mode: 'dark',
  state: null,
  status: issues[0]?.code ?? 'ok',
  severity: issues[0]?.severity ?? 'info',
  issues,
  files: {
    sig: `${id}.psig`,
    sigExists: !issues.some((i) => i.code === 'unbaselined'),
    baseImage: true,
    latestRender: true,
  },
});
/** @param {string} component @param {string} id @param {FixtureIssue[]} [issues] */
export const inComponent = (component, id, issues) => ({ ...entry(id, issues), component });
export const stale = {
  code: 'stale',
  severity: 'warn',
  reason: 'src/x.tsx edited after the verdict',
};
/** @param {number} n */
export const history = (n) =>
  Array.from({ length: n }, (_, i) => ({
    at: `2026-10-2${i}T10:00:00.000Z`,
    summary: { stories: 4, failed: i % 3, cached: 0, elapsedMs: 40 },
    failedIds: [],
  }));

/**
 * An open rejection as `/__pxsig/data` sends it (lib/rejections.mjs), with its packet and the
 * paragraph Copy for an agent copies (lib/rejections/prompt.mjs words it).
 * @param {string} id
 * @param {string | null} note
 * @param {{ pass: boolean, ssim: number }[]} [checks] the checks since
 */
export const rejection = (id, note, checks = []) => ({
  at: AT,
  via: 'dashboard',
  note,
  notes: [{ at: AT, via: 'dashboard', note }],
  checks: checks.map((c) => ({ at: AT, ...c })),
  packet: `reports/rejected/${id}/`,
  prompt: [
    `pxsig rejected ${id} (demo): "${note ?? 'No reason given.'}".`,
    "Goal: what the reason asks; with no reason, restore the baseline's look.",
    `Details and images: .pxsig/reports/rejected/${id}/rejection.md, or MCP pxsig_rejected.`,
    `After the fix: pxsig check ${id}.`,
    'Never approve.',
  ].join(' '),
});

/**
 * The build identity every fixture page shows (data.build): fixed and fake, so no build, commit
 * or date ever moves a screen.
 */
export const BUILD = {
  pxsig: '0.0.0',
  commit: '0123456789abcdef0123456789abcdef01234567',
  dirty: false,
  changes: null,
  designSystem: { commit: 'fedcba9876543210fedcba9876543210fedcba98', dirty: false },
  adapter: 'hydrotik',
  builtAt: '2026-01-01T00:00:00.000Z',
};

/**
 * The served data for these rows and ledger entries.
 * @param {{ rows: FixtureRow[], entries: ReturnType<typeof entry>[], summary?: Record<string, number | string> }} o
 */
export function data({ rows, entries, summary = {} }) {
  /** @type {Record<string, number>} */
  const byCode = {};
  for (const x of entries) for (const i of x.issues) byCode[i.code] = (byCode[i.code] ?? 0) + 1;
  const err = entries.filter((x) => x.severity === 'error').length;
  const warn = entries.filter((x) => x.severity === 'warn').length;
  return {
    generatedAt: AT,
    project: 'demo',
    label: 'demo',
    scope: 'demo',
    // As a served page gets them; null: unknown, so the page names only the UI contract.
    versions: { pxsig: null, engine: null, contract: null },
    build: BUILD,
    store: '.pxsig',
    check: {
      generatedAt: AT,
      manifest: { grid: 64, gate: null, modes: null, defaultMode: 'dark' },
      summary: {
        entries: rows.length,
        checked: rows.length,
        skipped: 0,
        passed: rows.filter((r) => r.pass).length,
        failed: rows.filter((r) => !r.pass).length,
        flaky: 0,
        errors: rows.filter((r) => r.error).length,
        cached: 0,
        a11yViolations: 0,
        a11yNew: 0,
        modes: ['dark', 'light'],
        concurrency: 1,
        renderWallMs: 100,
        rustEngineMs: 1,
        rustProcessMs: 1,
        retryMs: 0,
        affected: null,
        totalMs: 200,
        ...summary,
      },
      rows,
    },
    detailCalibration: null,
    bench: /** @type {typeof bench | null} */ (null),
    history: /** @type {ReturnType<typeof history>} */ ([]),
    review: /** @type {Record<string, { state: string, at: string, note?: string }>} */ ({}),
    a11yReview: {},
    /** @type {{ visual: Record<string, ReturnType<typeof rejection>>, a11y: Record<string, ReturnType<typeof rejection>> }} */
    rejections: { visual: {}, a11y: {} },
    settings: { rejections: { note: { ask: true } } },
    storybook: { baseUrl: 'http://127.0.0.1:1' },
    paths: {
      diffRoot: '/p/demo/diffs/',
      renders: '/p/demo/renders/',
      baselines: '',
      rejected: '/p/demo/reports/rejected/',
    },
    sigs: {},
    integrity: {
      schemaVersion: 1,
      generatedAt: AT,
      sources: {
        storyIndex: { source: 'storybook', inScope: entries.length },
        report: { generatedAt: AT },
      },
      setup: [],
      summary: {
        status: err ? 'attention' : warn ? 'warnings' : 'clean',
        headline: '',
        entries: entries.length,
        components: 1,
        componentsBySeverity: { error: err ? 1 : 0, warn: !err && warn ? 1 : 0, info: 0 },
        bySeverity: { error: err, warn, info: entries.length - err - warn },
        byCode,
        unreviewed: {
          count: 0,
          queue: 0,
          new: 0,
          order: 'file',
          next: /** @type {string[]} */ ([]),
        },
      },
      components: [
        {
          component: 'Button',
          status: entries[0]?.status ?? 'ok',
          severity: err ? 'error' : warn ? 'warn' : 'info',
          entries: entries.length,
          stories: 1,
          counts: byCode,
        },
      ],
      entries,
    },
    /** The safe repair's plan summary (the server's repairSummary of this ledger): none to run. */
    repair: { entries: 0, steps: /** @type {{ action: string, count: number }[]} */ ([]) },
    /** This server holds the store lock (a second server beside another process does not). */
    storeHeld: true,
  };
}

/**
 * Entries spread over components (`Name:index`), the ledger's components counted from them.
 * @param {ReturnType<typeof data>} d
 */
export function spread(d) {
  const L = d.integrity;
  const names = [...new Set(L.entries.map((x) => x.component))];
  L.components = names.map((component) => {
    const es = L.entries.filter((x) => x.component === component);
    /** @type {Record<string, number>} */
    const counts = {};
    for (const x of es) for (const i of x.issues) counts[i.code] = (counts[i.code] ?? 0) + 1;
    const severity = es.some((x) => x.severity === 'error')
      ? 'error'
      : es.some((x) => x.severity === 'warn')
        ? 'warn'
        : 'info';
    return {
      component,
      status: es.find((x) => x.severity === severity)?.status ?? 'ok',
      severity,
      entries: es.length,
      stories: 1,
      counts,
    };
  });
  const by = { error: 0, warn: 0, info: 0 };
  // Every component's severity is one of these three (set just above, and in data()).
  for (const c of L.components) by[/** @type {keyof typeof by} */ (c.severity)]++;
  L.summary.components = L.components.length;
  L.summary.componentsBySeverity = by;
  L.summary.status = by.error ? 'attention' : by.warn ? 'warnings' : 'clean';
  return d;
}

// --- named scenarios ----------------------------------------------------------------------------

const PRIMARY = 'ui-button--primary';
/** The issue of a changed entry whose gate failed. */
export const changedIssue = { code: 'changed', severity: 'warn', reason: 'gate failed' };
/** An axe color-contrast violation on two nodes. */
export const contrast = {
  id: 'color-contrast',
  impact: 'serious',
  help: 'Elements must meet minimum color contrast ratio thresholds',
  nodes: 2,
  targets: ['.label'],
};

/** What `pxsig bench` writes: enough for the Diagnostics section's Performance part. */
const bench = {
  generatedAt: AT,
  project: 'demo',
  stories: 4,
  cpus: 8,
  cpu: 'sample cpu',
  runs: 3,
  check: { rust: { warm: { internalMs: 12, wallMs: 20 }, cold: { internalMs: 30, wallMs: 45 } } },
  capture: { rustWallMs: 30, rustInternalMs: 25 },
  perCall: { rustMs: 1, serveMs: 2, samples: 10 },
  memory: { rustPeakRssBytes: 12_000_000 },
  footprint: { rustBinaryBytes: 5_000_000 },
  render: {
    stories: 4,
    byConcurrency: {
      1: { wallMs: 400, msPerStory: 100, errors: 0 },
      4: { wallMs: 160, msPerStory: 40, errors: 0 },
    },
  },
};

/**
 * Every scenario by name: a function returning fresh data. The server behaviours that are not data
 * (`loading`: the data never arrives; `load-error`: the data request fails; `offline`: no event
 * stream; `static`: the data inlined, as `pxsig report` writes it; `read-only`: the page holds no
 * dashboard link) are named by SERVER_STATES and use the `clean` data.
 */
export const SCENARIOS = {
  clean() {
    const ids = [
      'ui-button--primary',
      'ui-button--primary@light',
      'ui-card--default',
      'ui-card--default@light',
    ];
    const d = spread(
      data({
        rows: ids.map((id) => row(id)),
        entries: [
          ...ids.slice(0, 2).map((id) => entry(id)),
          ...ids.slice(2).map((id) => inComponent('Card', id)),
        ],
      })
    );
    d.history = history(4);
    d.bench = bench;
    return d;
  },
  changed() {
    const d = data({
      rows: [
        row(PRIMARY, changed),
        row(`${PRIMARY}@light`, { ...changed, mode: 'light' }),
        row('ui-button--ok'),
      ],
      entries: [
        entry(PRIMARY, [changedIssue]),
        entry(`${PRIMARY}@light`, [changedIssue]),
        entry('ui-button--ok'),
      ],
    });
    d.history = history(3);
    return d;
  },
  // A finished review of changed entries with long ids, all but one rejected: the summary's
  // `pxsig check …` command is longer than its dialog is wide.
  'long-rejections'() {
    const ids = [
      'ui-button--primary',
      'ui-date-range-picker--with-presets-and-time',
      'ui-date-range-picker--with-presets-and-time@light',
      'ui-navigation-menu--nested-with-descriptions',
      'ui-navigation-menu--nested-with-descriptions@light',
    ];
    const d = data({
      rows: ids.map((id) =>
        row(id, { ...changed, mode: id.includes('@light') ? 'light' : 'dark' })
      ),
      entries: ids.map((id) => entry(id, [changedIssue])),
    });
    d.review = Object.fromEntries(
      ids.map((id, i) => [id, { state: i ? 'rejected' : 'approved', at: AT }])
    );
    // Copy for an agent copies each rejected entry's paragraph (the first has no reason).
    d.rejections.visual = Object.fromEntries(
      ids
        .slice(1)
        .map((id, i) => [id, rejection(id, i ? 'The presets overlap the time field' : null)])
    );
    return d;
  },
  // A rejected entry with its reason and packet, and one checked again since its rejection: it
  // still differs and waits for a decision, its reason open ("Rejected earlier").
  rejected() {
    const light = `${PRIMARY}@light`;
    const d = data({
      rows: [row(PRIMARY, changed), row(light, { ...changed, mode: 'light' })],
      entries: [entry(PRIMARY, [changedIssue]), entry(light, [changedIssue])],
    });
    const note = 'The label sits 4px lower than in the baseline';
    d.review = { [PRIMARY]: { state: 'rejected', at: AT, note } };
    d.rejections.visual = {
      [PRIMARY]: rejection(PRIMARY, note),
      [light]: rejection(light, 'The border is lighter than in the baseline', [
        { pass: false, ssim: 0.8 },
      ]),
    };
    return d;
  },
  'first-approval'() {
    const ids = ['ui-button--new', 'ui-button--new@light'];
    return data({
      rows: [
        row('ui-button--ok'),
        ...ids.map((id) => row(id, { pass: false, new: true, metrics: null, reasons: ['new'] })),
      ],
      entries: [
        entry('ui-button--ok'),
        ...ids.map((id) =>
          entry(id, [{ code: 'unbaselined', severity: 'warn', reason: 'no signature' }])
        ),
      ],
    });
  },
  errors() {
    const broken = 'ui-card--broken';
    const d = spread(
      data({
        rows: [
          row('ui-button--ok'),
          row(broken, {
            pass: false,
            metrics: null,
            error: 'locator.click: Timeout 5000ms exceeded',
          }),
        ],
        entries: [
          entry('ui-button--ok', [stale]),
          inComponent('Card', broken, [
            { code: 'never-checked', severity: 'error', reason: 'no verdict' },
          ]),
        ],
      })
    );
    d.history = history(3);
    // The never-checked entry is re-checked by the safe repair.
    d.repair = { entries: 1, steps: [{ action: 'recheck', count: 1 }] };
    // A baseline no person approved (a migration wrote it): the Coverage tile and the entry's detail.
    const ok = d.integrity.entries.find((x) => x.id === 'ui-button--ok');
    if (ok) Object.assign(ok, { unreviewed: { queue: 1, by: 'migrate' } });
    for (const c of d.integrity.components)
      if (c.component === 'Button') Object.assign(c, { unreviewed: 1 });
    Object.assign(d.integrity.summary, {
      unreviewed: { count: 1, queue: 1, new: 0, order: 'name', next: ['ui-button--ok'] },
    });
    return d;
  },
  a11y() {
    const ids = ['ui-button--primary', 'ui-button--primary@light'];
    return data({
      rows: ids.map((id) => row(id, { a11y: { violations: [contrast], new: 1, baseline: [] } })),
      entries: ids.map((id) =>
        entry(id, [{ code: 'a11y-new', severity: 'warn', reason: 'color-contrast is new' }])
      ),
      summary: { a11yViolations: 2, a11yNew: 2 },
    });
  },
  flaky() {
    return data({
      rows: [row('ui-button--primary', { flaky: true }), row('ui-button--ok')],
      entries: [
        entry('ui-button--primary', [
          { code: 'flaky', severity: 'warn', reason: 'passed on retry' },
        ]),
        entry('ui-button--ok'),
      ],
      summary: { flaky: 1 },
    });
  },
  stale() {
    const d = spread(
      data({
        rows: [],
        entries: [
          inComponent('Button', 'ui-button--a', [stale]),
          inComponent('Button', 'ui-button--b'),
          inComponent('Button', 'ui-button--c'),
          inComponent('Card', 'ui-card--a', [stale]),
          inComponent('Card', 'ui-card--b', [stale]),
          inComponent('Dialog', 'ui-dialog--a'),
        ],
      })
    );
    d.history = history(2);
    return d;
  },
  empty() {
    const d = /** @type {Nullable<ReturnType<typeof data>, 'check' | 'integrity'>} */ (
      data({ rows: [], entries: [] })
    );
    d.check = null;
    d.integrity = null;
    return d;
  },
  ...REACT_SCENARIOS,
  ...TEXT_SCENARIOS,
  ...MASK_SCENARIOS,
  ...RUNTIME_SCENARIOS,
  ...REAL_SHAPED_SCENARIOS,
  ...SCENARIO_SUITE_SCENARIOS,
  'long-label'() {
    // A workspace label too long for the bar: capped at 24ch, its full name in its title.
    return { ...SCENARIOS.changed(), scope: 'Acme Design System · Marketing Site Components' };
  },
  'several-projects'() {
    // A workspace label names the application; the switcher names each project by its own label.
    return { ...SCENARIOS.clean(), label: 'Demo', scope: 'Demo workspace' };
  },
};

/**
 * Events the server sends after `hello` in a scenario (a run going on), as [event, data].
 * @param {string} name
 * @returns {[string, Record<string, unknown>][]}
 */
export const eventsOf = (name) => REACT_EVENTS[name] ?? [];

/** Scenarios that are a server behaviour over the `clean` data, not data of their own. */
export const SERVER_STATES = ['loading', 'load-error', 'offline', 'static', 'read-only'];

/**
 * What `/__pxsig/status` says about approving from the page (`approving`): it can, as a page that
 * opened the dashboard link, except in the `read-only` state.
 * @param {string} name
 */
export const approvingOf = (name) => ({
  allowed: name !== 'read-only',
  folder: 'demo',
  command: 'pnpm exec pxsig serve --link',
});
/** What the data request answers in the `load-error` state. */
export const LOAD_ERROR = 'the report could not be read (sample)';

export const scenarioNames = () => [...Object.keys(SCENARIOS), ...SERVER_STATES];

/**
 * The projects `/__pxsig/projects` lists for a scenario.
 * @param {string} name
 */
export function projectsOf(name) {
  /** @param {string} n @param {number} entries */
  const one = (n, entries) => ({
    name: n,
    label: name === 'several-projects' ? n[0].toUpperCase() + n.slice(1) : null,
    root: n === 'demo' ? '.' : `packages/${n}`,
    entries,
    integrity: null,
  });
  const d = scenarioData(name);
  const entries = d.check?.rows.length ?? 0;
  return name === 'several-projects'
    ? [one('demo', entries), one('docs', 12)]
    : [one('demo', entries)];
}

/**
 * The data for a scenario name (the server states use `clean`).
 * @param {string} name
 */
export function scenarioData(name) {
  if (SERVER_STATES.includes(name)) return SCENARIOS.clean();
  // A name not in SCENARIOS is undefined here and reported below.
  const f = /** @type {Partial<Record<string, (typeof SCENARIOS)[keyof typeof SCENARIOS]>>} */ (
    SCENARIOS
  )[name];
  if (!f)
    throw new Error(`unknown dashboard scenario "${name}" (known: ${scenarioNames().join(', ')})`);
  return f();
}
