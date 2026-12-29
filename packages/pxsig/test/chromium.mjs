/**
 * chromium.mjs — whether Playwright's Chromium is installed: a stat of its executablePath(), as
 * pxsig's preflight checks it (src/tools/preflight.mjs); an executablePath() that throws counts as
 * not installed. Nothing is launched, so a test file that only imports this starts no browser,
 * and a test that renders and cannot launch fails with the launch's own error rather than
 * skipping.
 */
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';

/** @returns {boolean} */
const installed = () => {
  try {
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
};

export const hasChromium = installed();
