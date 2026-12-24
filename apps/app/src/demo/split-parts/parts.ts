import { DEVBOX, MAC_MINI } from '../linked';
import { E2E_RUN, LOAD_RUN } from './heavy-runs/heavy-runs';

export const OVEN_FILES = {
  'src/oven.ts': `const OVEN = 'http://cake-oven:4100';
const TIMEOUT_MS = 30_000;

/** Bakes a chamber's cake. An oven that takes too long leaves the chamber without one. */
export const bakeCake = async (chamber: string) => {
  const response = await fetch(\`\${OVEN}/chambers/\${chamber}\`, {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => undefined);

  return response?.ok ?? false;
};
`,
};

export const FIX_FILES = {
  'src/oven.ts': `const OVEN = 'http://cake-oven:4100';
const TIMEOUT_MS = 30_000;
const TRIES = 3;

const bakeOnce = async (chamber: string) => {
  const response = await fetch(\`\${OVEN}/chambers/\${chamber}\`, {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => undefined);

  return response?.ok ?? false;
};

/** Bakes a chamber's cake, and tries again when the oven takes too long. */
export const bakeCake = async (chamber: string) => {
  for (let tried = 0; tried < TRIES; tried += 1) {
    if (await bakeOnce(chamber)) return true;
  }

  return false;
};
`,
};

const E2E_FILES = {
  'playwright.config.ts': `import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 60_000,
  webServer: { command: 'bun run dev', port: 4173 },
  use: { baseURL: 'http://localhost:4173' },
  projects: [
    { name: 'chrome', use: devices['Desktop Chrome'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
    { name: 'iphone', use: devices['iPhone 15'] },
    { name: 'pixel', use: devices['Pixel 7'] },
  ],
});
`,
  'e2e/slow-oven.ts': `/** An oven that bakes every cake, and takes its time over each. */
export const startSlowOven = (delayMs: number) =>
  Bun.serve({
    port: 4100,
    fetch: async () => {
      await Bun.sleep(delayMs);

      return Response.json({ baked: true });
    },
  });
`,
  'e2e/slow-oven.e2e.ts': `import { expect, test } from '@playwright/test';

import { startSlowOven } from './slow-oven';

const CHAMBERS = ['01', '04', '07', '09', '11', '12'];

for (const chamber of CHAMBERS) {
  test(\`chamber \${chamber} gets its cake from a slow oven\`, async ({ page }) => {
    const oven = startSlowOven(20_000);

    try {
      await page.goto('/chambers');

      const card = page.getByRole('article').filter({ hasText: \`Chamber \${chamber}\` });

      await expect(card).not.toContainText('Cake missing', { timeout: 30_000 });
    } finally {
      await oven.stop(true);
    }
  });
}
`,
};

const LOAD_FILES = {
  'load/board.ts': `const BOARD = Bun.env.BOARD_URL ?? 'http://localhost:4173/chambers';
const VISITORS = 10_000;

const visit = async () => {
  const response = await fetch(BOARD).catch(() => undefined);

  await response?.text();

  return response?.ok ?? false;
};

const visits = await Promise.all(Array.from({ length: VISITORS }, visit));
const served = visits.filter(Boolean).length;

console.log(\`\${served} of \${VISITORS} visitors saw the board\`);
process.exit(served === VISITORS ? 0 : 1);
`,
};

export type MachinePart = {
  title: string;
  brief: string;
  instance: string;
  branch: string;
  commit: string;
  files: Record<string, string>;
  run: string;
  answer: string;
  workMs: number;
};

export const MACHINE_PARTS: MachinePart[] = [
  {
    title: 'E2E: every page, every browser',
    brief:
      'In a branch of its own, write e2e tests for a slow oven on every chamber, and run the whole suite on three browsers and two phones. The fix and the load test are separate parts.',
    instance: MAC_MINI.url,
    branch: 'e2e-every-browser',
    commit: 'Test every chamber with a slow oven, on every browser',
    files: E2E_FILES,
    run: E2E_RUN.command,
    answer: 'All 640 e2e tests pass, on three browsers and two phones.',
    workMs: 14_000,
  },
  {
    title: 'Load test: 10,000 visitors at once',
    brief:
      'In a branch of its own, write load/board.ts, which opens the chamber board for 10,000 visitors at once, and run it. The fix and the e2e tests are separate parts.',
    instance: DEVBOX.url,
    branch: 'load-test-visitors',
    commit: 'Open the board for 10,000 visitors at once',
    files: LOAD_FILES,
    run: LOAD_RUN.command,
    answer: '10,000 visitors at once, and the board holds.',
    workMs: 11_000,
  },
];

export const FIX_PART = {
  title: 'Fix: try the oven again',
  brief:
    'Chamber 09 has no cake because the oven timed out once. Make bakeCake in src/oven.ts try up to three times. The e2e tests and the load test are separate parts.',
  branch: 'fix-try-the-oven-again',
  files: FIX_FILES,
  answer: 'The oven gets three tries now.',
};
