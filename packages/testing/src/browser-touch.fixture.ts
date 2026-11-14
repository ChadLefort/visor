import type { Page } from '@playwright/test';

type TouchPoint = { x: number; y: number };

/**
 * Moves one finger or more from and to points over ten frames, as a swipe or a pinch does, with
 * Chrome's own touch events: Playwright's touch input stops at a tap. Needs `hasTouch`.
 */
export const moveTouches = async (page: Page, touches: { from: TouchPoint; to: TouchPoint }[]) => {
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
  } finally {
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await session.detach();
  }
};
