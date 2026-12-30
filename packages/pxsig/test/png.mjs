/**
 * png.mjs — PNG fixtures with no dependencies: `png(w, h, px)` (the scripts' encoder,
 * scripts/lib/png.mjs) and the two renders fixture.mjs's stores hold (a checkerboard, and the same
 * with a red block). fixture.mjs re-exports them.
 */
import { png } from '../../../scripts/lib/png.mjs';

export { png };
export const CHECKER = png(128, 128, (x, y) =>
  ((x >> 4) + (y >> 4)) % 2 ? [230, 230, 230] : [40, 60, 90]
);
export const BROKEN = png(128, 128, (x, y) =>
  x > 24 && x < 104 && y > 24 && y < 104
    ? [220, 20, 20]
    : ((x >> 4) + (y >> 4)) % 2
      ? [230, 230, 230]
      : [40, 60, 90]
);
