/**
 * The page's `Math.random` during a capture: a seeded generator, so a render is the same on every
 * run, and successive calls still differ (code that makes ids with `Math.random()` gets distinct
 * ids). An init script (`context.addInitScript(installSeededRandom, RANDOM_SEED)`): self-contained,
 * since Playwright sends its source to the page; it runs again on every navigation, so every story
 * starts from the same seed.
 */

/** The seed every capture starts from. Changing it changes every render that draws on randomness. */
export const RANDOM_SEED = 0x5eed;

/**
 * Replace `Math.random` with mulberry32 seeded with `seed`: values in [0, 1), the same sequence
 * for the same seed.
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
}
