import type { CDPSession, Page } from '@playwright/test';
import { FRAME_BUILD_ENV } from '@visor/frame/browser-setup';
import { expect, test as base } from '@visor/testing/browser.fixture';

import { FIXTURE_CODE, type FrameServer, startFrameServer } from './server.fixture';

type Options = { pair?: boolean };

/**
 * The frame's browser tests: the production build on a stand-in Visor of the test's own, at the
 * frame's 1280 by 800 and DPR 1 with touch. `openFrame` pairs the page through the fragment as the
 * kiosk does, unless `pair` is false. `throttle` slows the CPU as CDP does, 6 for the frame's board.
 * A file that sets `now` freezes the page's clock there, its timers still running, and the stand-in
 * Visor dates its fixtures from the same instant, so no hour of the day or runner's zone fails it.
 */
export const test = base.extend<{
  now: number | undefined;
  frame: FrameServer;
  openFrame: (options?: Options) => Promise<void>;
  throttle: (rate: number) => Promise<CDPSession>;
}>({
  now: [undefined, { option: true }],
  frame: async ({ page, now, timezoneId }, use) => {
    const dist = process.env[FRAME_BUILD_ENV];

    if (!dist)
      throw new Error(
        `${FRAME_BUILD_ENV} isn't set: run the frame's tests through Playwright's config, whose global setup builds it.`,
      );

    // The harness answers /api/ with 404s for fixture pages; this stand-in answers the frame's.
    await page.unroute('**/api/**');

    if (now !== undefined) await page.clock.setFixedTime(now);

    const server = startFrameServer({ dist, paired: false, now, timeZone: timezoneId });

    await use(server);
    server.stop();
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

/** Waits until the first slide has faded in over the idle screen. */
export const photoShown = (page: Page) => expect(page.locator('.slide.is-front')).toHaveCount(1);

/** The JS heap after a full garbage collection, in bytes. */
export const heapAfterGc = async (page: Page) => {
  const session = await page.context().newCDPSession(page);

  await session.send('HeapProfiler.collectGarbage');

  const { usedSize } = await session.send('Runtime.getHeapUsage');

  await session.detach();

  return usedSize;
};
