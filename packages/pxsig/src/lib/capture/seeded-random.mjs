/**
 * The page's `Math.random` during a capture: a seeded generator, so successive calls differ (code
 * that makes ids with `Math.random()` gets distinct ids) and a story's values do not depend on
 * which stories rendered before it.
 *
 * - `installSeededRandom` is an init script (`context.addInitScript(installSeededRandom,
 *   RANDOM_SEED)`): self-contained, since Playwright sends its source to the page. It runs on every
 *   page load.
 * - Stories of one file are switched in place, without a load, so capture calls `RESEED_RANDOM`
 *   (`page.evaluate`) before each switch: every story starts from the seed either way.
 */

/** The seed every story starts from. Changing it changes every render that draws on randomness. */
export const RANDOM_SEED = 0x5eed;

/**
 * Replace `Math.random` with mulberry32 seeded with `seed` (values in [0, 1), the same sequence for
 * the same seed), and define `__pxsigReseed()`, which starts the sequence again from `seed`.
 * @param {number} seed
 */
export function installSeededRandom(seed) {
  let s = seed >>> 0;
  Math.random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  Object.defineProperty(globalThis, '__pxsigReseed', {
    value: () => {
      s = seed >>> 0;
    },
    configurable: true,
  });
}

/** For `page.evaluate` before an in-place story switch: start the page's sequence again. */
export const RESEED_RANDOM = () => {
  /** @type {{ __pxsigReseed?: () => void }} */ (
    /** @type {unknown} */ (globalThis)
  ).__pxsigReseed?.();
};
