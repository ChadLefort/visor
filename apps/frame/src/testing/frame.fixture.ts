import type { CDPSession, Page } from '@playwright/test';
import { DEFAULT_FRAME_LAYOUT } from '@visor/frame-shared/wire/frame';
import type { FrameCard, FrameLayout } from '@visor/frame-shared/wire/frame';
import { appBuild } from '@visor/testing/browser/browser-builds.fixture';
import { expect, test as base } from '@visor/testing/browser/browser.fixture';

import { FIXTURE_CODE, startFrameServer } from './server.fixture';
import type { FrameServer } from './server.fixture';

type Options = { pair?: boolean };

export const test = base.extend<{
  now: number | undefined;
  frame: FrameServer;
  openFrame: (options?: Options) => Promise<void>;
  throttle: (rate: number) => Promise<CDPSession>;
}>({
  now: [undefined, { option: true }],
  frame: async ({ page, now, timezoneId }, use) => {
    const dist = appBuild('frame');

    await page.unroute('**/api/**');

    if (now !== undefined) await page.clock.setFixedTime(now);

    const server = startFrameServer({ dist, paired: false, now, timeZone: timezoneId });

    await use(server);
    await server.stop();
  },
  throttle: async ({ page }, use) => {
    await use(async (rate) => {
      const session = await page.context().newCDPSession(page);

      await session.send('Emulation.setCPUThrottlingRate', { rate });

      return session;
    });
  },
  openFrame: async ({ page, frame }, use) => {
    await use(async ({ pair = true } = {}) => {
      await page.goto(pair ? `${frame.url}#pair=${FIXTURE_CODE}` : frame.url);
    });
  },
});

/** The frame's screen, for each test file's `test.use`: a fixture module's own wouldn't reach them. */
export const FRAME_SCREEN = {
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  hasTouch: true,
};

export { expect };

/**
 * Stops the page's installed clock just ahead of where it is, so no timer fires until the test runs
 * it on with `page.clock.runFor`. The clock runs on while the page is asked its time, so a busy
 * machine can pass that point first; then it asks again.
 */
export const pauseClock = async (page: Page) => {
  for (let tries = 1; ; tries++) {
    const at = (await page.evaluate(() => Date.now())) + 100;

    try {
      await page.clock.pauseAt(at);

      return;
    } catch (error) {
      if (tries === 3) throw error;
    }
  }
};

export const photoShown = (page: Page) => expect(page.locator('.slide.is-front')).toHaveCount(1);

export const wake = async (page: Page) => {
  await photoShown(page);
  await page.getByRole('button', { name: 'Show today' }).tap();
};

export const homeLayout = (cards: FrameCard[]): FrameLayout => ({
  ...DEFAULT_FRAME_LAYOUT,
  tabs: [{ id: 'home', title: 'Home', areaChips: false, pages: [{ cards }] }],
});

export const tile = (page: Page, name: string) =>
  page.locator('.tile').filter({ has: page.getByText(name, { exact: true }) });

export const homeCalls = (frame: FrameServer) =>
  frame.calls.filter(({ path }) => path === '/home/call').map(({ body }) => body);

export const heapAfterGc = async (page: Page) => {
  const session = await page.context().newCDPSession(page);

  await session.send('HeapProfiler.collectGarbage');

  const { usedSize } = await session.send('Runtime.getHeapUsage');

  await session.detach();

  return usedSize;
};

export const resourcesAfterGc = async (page: Page) => {
  const session = await page.context().newCDPSession(page);

  await session.send('Performance.enable');
  await session.send('HeapProfiler.collectGarbage');

  const { metrics } = await session.send('Performance.getMetrics');

  await session.detach();

  return metrics.find(({ name }) => name === 'Resources')?.value ?? 0;
};
