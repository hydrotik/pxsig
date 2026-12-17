/**
 * The page's `Math.random` during a capture: a seeded generator, so successive calls differ (code
 * that makes ids with `Math.random()` gets distinct ids) and a story's values depend on nothing but
 * its own id.
 *
 * `installSeededRandom` is an init script (`context.addInitScript(installSeededRandom,
 * RANDOM_SEED)`): self-contained, since Playwright sends its source to the page. It runs on every
 * page load:
 * - from the load on, the sequence starts at `seed`, so what story modules draw while they load
 *   depends only on the load, not on which story the page opened on;
 * - when Storybook's channel is created, it listens for `storyRenderPhaseChanged`. Storybook (10)
 *   emits it synchronously with `newPhase: 'rendering'` just before it calls the story's render,
 *   after the story's module is loaded, its loaders ran and the previous story was torn down, both
 *   after a load and when stories are switched in place. Each time, the sequence starts again from
 *   a hash of `seed` and the story's id: the same values for that story whatever rendered before
 *   it, and other values for every other story. (Its `storyPrepared` comes too early: on a load,
 *   the preview still draws between the two.)
 *
 * The first render on a page also loads the renderer: React DOM draws twice while its module is
 * evaluated, after the reseed, and a story switched in place does not. So after a load,
 * `remountIfDrawn` renders the story once more when anything drew after the reseed: the remount
 * reseeds again, with the renderer already loaded, and the story gets the values a switched story
 * gets.
 */

/** The seed every capture starts from. Changing it changes every render that draws on randomness. */
export const RANDOM_SEED = 0x5eed;

/**
 * Replace `Math.random` with mulberry32 (values in [0, 1), the same sequence for the same seed),
 * reseeded per story when Storybook starts rendering it. `__pxsigReseed(id?)` starts the sequence
 * again: from the story `id`'s seed, or from `seed` with none.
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
  let drawn = 0;
  /** @param {string} [id] */
  const reseed = (id) => {
    s = id == null ? seed >>> 0 : seedOf(String(id));
    drawn = 0;
  };
  Math.random = () => {
    drawn++;
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const g = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));
  Object.defineProperty(g, '__pxsigReseed', { value: reseed, configurable: true });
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

/** For `page.evaluate`: how many values the page drew since the last reseed (0 without one). */
export const DRAWN = () =>
  /** @type {{ __pxsigDrawn?: () => number }} */ (
    /** @type {unknown} */ (globalThis)
  ).__pxsigDrawn?.() ?? 0;

/**
 * After a page load, once the story `id` has rendered: if anything drew from `Math.random` after
 * its reseed, remount it (Storybook's `forceRemount`) and wait until it has rendered again.
 * Resolves true when it remounted. In the page, via `page.evaluate(remountIfDrawn, id)`.
 * @param {string} id
 * @returns {Promise<boolean>}
 */
export function remountIfDrawn(id) {
  const w =
    /** @type {{ __pxsigDrawn?: () => number, __STORYBOOK_PREVIEW__?: { channel?: { on: (e: string, f: () => void) => void, off: (e: string, f: () => void) => void, emit: (e: string, p: unknown) => void }, currentRender?: { id?: string } } }} */ (
      /** @type {unknown} */ (globalThis)
    );
  const pv = w.__STORYBOOK_PREVIEW__;
  const ch = pv?.channel;
  if (!ch || !w.__pxsigDrawn?.() || pv?.currentRender?.id !== id) return Promise.resolve(false);
  return new Promise((resolve) => {
    const done = (/** @type {boolean} */ ok) => {
      clearTimeout(timer);
      ch.off('storyRendered', on);
      resolve(ok);
    };
    const on = () => {
      if (pv?.currentRender?.id === id) done(true);
    };
    const timer = setTimeout(() => done(false), 10000);
    ch.on('storyRendered', on);
    ch.emit('forceRemount', { storyId: id });
  });
}
