import { existsSync } from 'node:fs';

/** The Chrome browser tests and the demo run: `CHROME_BIN`, or Google Chrome's macOS install. */
export const CHROME =
  process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/**
 * Playwright's `executablePath`: CHROME where it's installed, as on a Mac, and otherwise nothing, so
 * Playwright launches its own Chromium, as in the Linux container.
 */
export const chromeExecutable = () => (existsSync(CHROME) ? CHROME : undefined);
