/**
 * What a story's page said at runtime while it rendered and settled: errors (uncaught exceptions,
 * unhandled promise rejections, `console.error` other than a React development warning) and
 * warnings (`console.warn`, React development warnings logged with `console.error`, source `react`,
 * and main-thread tasks over 50 ms). The check's `runtime` gate fails an entry with an error
 * (lib/enforcement); warnings are alerts only.
 *
 * `runtimeHook` is an init script: it keeps the page's messages from its first script on, in
 * windows (long tasks only from Storybook's `storyPrepared` for the story, not the page's boot).
 * `readRuntime` takes the window so far and starts the next one: render.mjs takes it once
 * an entry's capture is done, and again during a story switch (what the last story said after its
 * read, and while Storybook tore it down), which it adds to that story's. lib/runtime.mjs
 * `runtimeOf` turns a window into the row's `runtime`. The hook sends nothing anywhere and never
 * throws into the page.
 */
/** @import { Page } from 'playwright' */
/** @import { RuntimeRead } from '../../types.js' */
import {
  KEEP,
  READ_PARTS,
  READ_PART_CHARS,
  REACT_DEV_WARNINGS,
  readOf,
  UNREADABLE,
} from '../runtime.mjs';

/**
 * What `runtimeHook` is installed with (render.mjs): lib/runtime.mjs's React development warnings
 * and its bounds, so the page keeps what a row keeps.
 */
export const HOOK_OPTIONS = {
  react: REACT_DEV_WARNINGS.map((re) => /** @type {[string, string]} */ ([re.source, re.flags])),
  keep: KEEP,
  parts: READ_PARTS,
  chars: READ_PART_CHARS,
};

/**
 * The init script (`context.addInitScript`). Self-contained: Playwright sends its source, and
 * `HOOK_OPTIONS` as its argument.
 * @param {{ react?: [source: string, flags: string][], keep?: number, parts?: number, chars?: number }} [opts]
 *   `react`: patterns as `[source, flags]`; a `console.error` whose first argument (without React
 *   18's `Warning: `) matches one is a warning. `keep`: messages kept per kind and window, the rest
 *   only counted; `parts`, `chars`: arguments kept per message, characters kept per argument
 */
export function runtimeHook({
  react: patterns = [],
  keep = 10,
  parts: maxParts = 8,
  chars = 1000,
} = {}) {
  if (window.__pxsigRuntime) return;
  /** @type {RegExp[]} */
  const react = [];
  for (const [src, flags] of patterns)
    try {
      react.push(new RegExp(src, flags));
    } catch {
      // a pattern this browser cannot read: that warning stays an error
    }
  /** @param {unknown} first */
  const isReact = (first) => {
    if (typeof first !== 'string') return false;
    const f = first.startsWith('Warning: ') ? first.slice(9) : first;
    return react.some((re) => re.test(f));
  };
  /** @type {NonNullable<Window['__pxsigRuntime']>} */
  const s = {
    errors: [],
    warnings: [],
    errorCount: 0,
    warningCount: 0,
    from: 0,
    long: [],
    // A page load's window starts with the page, so the story's modules loading are in it.
    take() {
      // A task the observer reports after a new window started can have begun before it; and a
      // long task counts only from the story's render on (`from`, below).
      const long = s.long.filter(([start]) => start >= s.from).map(([, d]) => d);
      const read = {
        errors: s.errors,
        warnings: s.warnings,
        errorCount: s.errorCount,
        warningCount: s.warningCount,
        longTasks: long.length,
        longestMs: long.length ? Math.max(...long) : 0,
      };
      s.errors = [];
      s.warnings = [];
      s.errorCount = s.warningCount = 0;
      s.long = [];
      s.from = performance.now();
      return read;
    },
  };
  window.__pxsigRuntime = s;
  /** @param {unknown} v */
  const str = (v) => {
    if (v instanceof Error) return `${v.name}: ${v.message}`;
    if (typeof v === 'string') return v;
    if (typeof v === 'function') return '[function]';
    if (typeof v === 'object' && v !== null)
      try {
        return JSON.stringify(v) ?? '[object]';
      } catch {
        // a cycle, a BigInt inside
        return Object.prototype.toString.call(v);
      }
    return String(v);
  };
  /**
   * @param {'errors' | 'warnings'} list
   * @param {'exception' | 'rejection' | 'console' | 'react'} source
   * @param {unknown[]} parts
   */
  const note = (list, source, parts) => {
    try {
      if (list === 'errors') s.errorCount++;
      else s.warningCount++;
      if (s[list].length < keep)
        s[list].push({
          source,
          parts: parts.slice(0, maxParts).map((p) => str(p).slice(0, chars)),
        });
    } catch {
      // never into the page
    }
  };
  for (const [level, list] of /** @type {const} */ ([
    ['error', 'errors'],
    ['warn', 'warnings'],
  ])) {
    const orig = console[level];
    console[level] = function (...args) {
      // React's development warnings are logged with console.error: alerts, not errors.
      if (level === 'error' && isReact(args[0])) note('warnings', 'react', args);
      else note(list, 'console', args);
      return orig.apply(this, args);
    };
  }
  // Script errors only: a resource that failed to load fires a plain Event, which does not bubble.
  window.addEventListener('error', (e) =>
    note('errors', 'exception', [e.error instanceof Error ? e.error : e.message])
  );
  window.addEventListener('unhandledrejection', (e) =>
    note('errors', 'rejection', [e.reason instanceof Error ? e.reason : str(e.reason)])
  );
  // Long tasks count from the moment Storybook prepares the story (it emits `storyPrepared` just
  // before rendering it), so a page's boot (the bundle, the preview starting) alerts on no story.
  // Storybook assigns its preview to `window.__STORYBOOK_PREVIEW__` with its channel already set.
  /** @param {unknown} pv */
  const watch = (pv) => {
    try {
      /** @type {{ channel?: { on(e: string, f: () => void): void } } | undefined} */ (
        pv
      )?.channel?.on('storyPrepared', () => {
        s.from = performance.now();
      });
    } catch {
      // a preview without a channel: long tasks count from the window's start
    }
  };
  try {
    /** @type {unknown} */
    let current = window.__STORYBOOK_PREVIEW__;
    watch(current);
    Object.defineProperty(window, '__STORYBOOK_PREVIEW__', {
      configurable: true,
      enumerable: true,
      get: () => current,
      set: (v) => {
        current = v;
        watch(v);
      },
    });
  } catch {
    // the property cannot be redefined: long tasks count from the window's start
  }
  try {
    new PerformanceObserver((l) => {
      for (const t of l.getEntries())
        if (s.long.length < 1000) s.long.push([t.startTime, t.duration]);
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    // a browser without long tasks (Firefox, WebKit): none recorded
  }
}

/**
 * Take the page's window, never failing a render: lib/runtime.mjs `UNREADABLE` when it could not be
 * read (the read failed, as on a page left mid-navigation by an error or one whose hook a story
 * deleted or replaced, or took over 2 s, or what the page gave is not the hook's shape, `readOf`).
 * @param {Page} page
 * @returns {Promise<RuntimeRead | typeof UNREADABLE>}
 */
export async function readRuntime(page) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {Promise<null>} */
  const late = new Promise((ok) => {
    timer = setTimeout(() => ok(null), 2000);
  });
  try {
    const read = await Promise.race([
      page.evaluate(() => window.__pxsigRuntime?.take() ?? null).catch(() => null),
      late,
    ]);
    return readOf(read) ?? UNREADABLE;
  } finally {
    clearTimeout(timer);
  }
}
