/**
 * The page's `Math.random` during a capture: a seeded generator, so successive calls differ (code
 * that makes ids with `Math.random()` gets distinct ids), and what a story draws while it renders
 * comes from a sequence of its own, made from its id.
 *
 * `installSeededRandom` is an init script (`context.addInitScript(installSeededRandom,
 * RANDOM_SEED)`): self-contained, since Playwright sends its source to the page. It runs on every
 * page load:
 * - from the load on, the sequence starts at `seed`, so what story modules draw while they load
 *   depends only on the load, not on which story the page opened on;
 * - when Storybook's channel is created, it listens for `storyRenderPhaseChanged`. Storybook (10)
 *   emits it synchronously with `newPhase: 'rendering'` just before it calls the story's render
 *   (after the story's module is loaded, its loaders and `beforeEach` ran and the previous story
 *   was torn down), both after a load and when stories are switched in place. Each time, the
 *   sequence starts again from a hash of `seed` and the story's id. (Not on `storyPrepared`: a
 *   remount does not emit it, and loaders and `beforeEach` run between the two.)
 *
 * The first render on a page can also load the renderer: in a built React Storybook, React DOM
 * draws twice while its module is evaluated, after the reseed, and a story switched in place does
 * not. So after a load, capture calls `remountIfDrawn` for a story the manifest records without a
 * play function, which renders it once more when anything drew since the reseed: the remount
 * reseeds again, with the renderer already loaded, so the story draws what a switched story draws.
 *
 * Not covered: draws in loaders, `beforeEach`, or a play function before `mount()` (they come
 * before the reseed); timers left by the previous story; other modules first imported during a
 * render; a loaded story with a play function, or whose render is not finished in time (it keeps
 * the renderer's draws); a play function the manifest does not record (its story failed to load,
 * or it was added after `pxsig manifest` last ran), which a remount runs twice; a preview without
 * render-phase events (one sequence per page).
 */

/**
 * The seed every page load starts from, and that every story seed is made from. Changing it
 * changes every render that draws on randomness.
 */
export const RANDOM_SEED = 0x5eed;

/**
 * Replace `Math.random` with mulberry32 (values in [0, 1), the same sequence for the same seed),
 * reseeded per story when Storybook starts rendering it. `__pxsigDrawn()` counts the draws since
 * that reseed (-1 before the first).
 * @param {number} seed
 */
export function installSeededRandom(seed) {
  let s = seed >>> 0;
  /** FNV-1a of the story id, mixed with the seed. @param {string} id */
  const seedOf = (id) => {
    let h = (0x811c9dc5 ^ seed) >>> 0;
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
    return h;
  };
  // Draws since the last story reseed; -1 until the first, so a preview without phase events is
  // never remounted for nothing.
  let drawn = -1;
  /** @param {string} id */
  const reseed = (id) => {
    s = seedOf(id);
    drawn = 0;
  };
  Math.random = () => {
    if (drawn >= 0) drawn++;
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const g = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));
  Object.defineProperty(g, '__pxsigDrawn', { value: () => drawn, configurable: true });
  /** @type {unknown} */
  let channel;
  try {
    // Storybook assigns its channel to this global when the preview starts; listen on each one.
    Object.defineProperty(g, '__STORYBOOK_ADDONS_CHANNEL__', {
      configurable: true,
      get: () => channel,
      set: (c) => {
        channel = c;
        const ch =
          /** @type {{ on?: (e: string, f: (p: { newPhase?: string, storyId?: string }) => void) => void }} */ (
            c
          );
        if (typeof ch?.on === 'function')
          ch.on('storyRenderPhaseChanged', (p) => {
            if (p?.newPhase === 'rendering') reseed(p.storyId ?? '');
          });
      },
    });
  } catch {
    // The global is already fixed: every story then continues the page's sequence.
  }
}

/** For `page.evaluate`: the draws since the last story reseed (-1 before the first). */
export const DRAWN = () =>
  /** @type {{ __pxsigDrawn?: () => number }} */ (
    /** @type {unknown} */ (globalThis)
  ).__pxsigDrawn?.() ?? -1;

/**
 * After a page load, once the story `id` has rendered: if anything drew from `Math.random` since
 * its reseed, remount it (Storybook's `forceRemount`). Only a render that has finished is remounted
 * (it waits up to 1 s for `finished`): Storybook can reload the page to remount a pending one, and
 * aborts one that is still completing. Resolves false when it did not remount, and true once the
 * remount started rendering or ended (errored, aborted, finished), or after 10 s with no sign of it
 * (by then Storybook may have torn the old render down, its loaders still running); the caller
 * then waits, with its own limit, until the current render has ended. In the page, via
 * `page.evaluate(remountIfDrawn, id)`.
 * @param {string} id
 * @returns {Promise<boolean>}
 */
export function remountIfDrawn(id) {
  /** @typedef {{ newPhase?: string, storyId?: string }} Phase */
  const w =
    /** @type {{ __pxsigDrawn?: () => number, __STORYBOOK_PREVIEW__?: { channel?: { on: (e: string, f: (p: Phase) => void) => void, off: (e: string, f: (p: Phase) => void) => void, emit: (e: string, p: unknown) => void }, currentRender?: { id?: string, phase?: string } } }} */ (
      /** @type {unknown} */ (globalThis)
    );
  const pv = w.__STORYBOOK_PREVIEW__;
  const ch = pv?.channel;
  if (!ch || !((w.__pxsigDrawn?.() ?? -1) > 0) || pv?.currentRender?.id !== id)
    return Promise.resolve(false);
  const remount = () =>
    new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        ch.off('storyRenderPhaseChanged', on);
        resolve(true);
      };
      const on = (/** @type {Phase} */ p) => {
        if (
          p?.storyId === id &&
          ['rendering', 'errored', 'aborted', 'finished'].includes(p.newPhase ?? '')
        )
          done();
      };
      const timer = setTimeout(done, 10000);
      ch.on('storyRenderPhaseChanged', on);
      ch.emit('forceRemount', { storyId: id });
    });
  if (pv?.currentRender?.phase === 'finished') return remount();
  return new Promise((resolve) => {
    const on = (/** @type {Phase} */ p) => {
      if (p?.storyId !== id || p.newPhase !== 'finished') return;
      // The remount starts inside this 'finished' emit (the channel is synchronous). No phase
      // event of the old render follows: Storybook skips `aborted` for a finished render, and the
      // remount's 'loading' comes only after its teardown.
      clearTimeout(timer);
      ch.off('storyRenderPhaseChanged', on);
      resolve(remount());
    };
    const timer = setTimeout(() => {
      ch.off('storyRenderPhaseChanged', on);
      resolve(false);
    }, 1000);
    ch.on('storyRenderPhaseChanged', on);
  });
}
