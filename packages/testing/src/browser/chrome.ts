import { existsSync } from 'node:fs';

export const CHROME =
  process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// Returning undefined falls back to Playwright's bundled Chromium (e.g. in Linux containers).
export const chromeExecutable = () => (existsSync(CHROME) ? CHROME : undefined);
