import type { Page } from '@playwright/test';

type TouchPoint = { x: number; y: number };

/** Dispatches a multi-frame CDP touch gesture (Playwright's touch API only supports taps). Requires hasTouch. */
const REST_FRAMES = 6;

// oxlint-disable-next-line visor/comments -- Chrome's fling handling
/**
 * Moves fingers and lifts them. Lifted while still moving they fling, and Chrome on Linux sends no
 * click for a tap that comes right after; with `rests` they stop first.
 */
export const moveTouches = async (
  page: Page,
  touches: { from: TouchPoint; to: TouchPoint }[],
  { rests = false } = {},
) => {
  const session = await page.context().newCDPSession(page);

  const points = (progress: number) =>
    touches.map(({ from, to }, index) => ({
      id: index,
      x: from.x + (to.x - from.x) * progress,
      y: from.y + (to.y - from.y) * progress,
    }));

  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(0) });

  try {
    for (let step = 1; step <= 10; step++) {
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: points(step / 10),
      });
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }

    for (let frame = 0; rests && frame < REST_FRAMES; frame++) {
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
  } finally {
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await session.detach();
  }
};
