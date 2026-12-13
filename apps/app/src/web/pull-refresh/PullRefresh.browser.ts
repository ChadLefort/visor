import type { Locator, Page } from '@playwright/test';
import { PULL_REFRESH } from '@visor/brand/loading-ring';
import { expect, test } from '@visor/testing/browser/browser.fixture';

const reads = (page: Page) => page.locator('#reads');

const ring = (page: Page) => page.locator('.pull-refresh .loading-ring');

const drag = (from: Locator, distance: number, release = 'touchend', sideways = 0) =>
  from.evaluate(
    async (target, [by, end, across]) => {
      let x = 100;

      const touch = (y: number) => new Touch({ identifier: 1, target, clientX: x, clientY: y });

      const send = (type: string, y: number) =>
        target.dispatchEvent(
          new TouchEvent(type, {
            touches: type === 'touchend' ? [] : [touch(y)],
            changedTouches: [touch(y)],
            bubbles: true,
            cancelable: true,
          }),
        );

      send('touchstart', 100);

      let scrolls = true;

      for (let step = 1; step <= 10; step++) {
        x = 100 + (across * step) / 10;
        scrolls = send('touchmove', 100 + (by * step) / 10) && scrolls;
        await new Promise((resolve) => {
          requestAnimationFrame(resolve);
        });
      }

      send(end, 100 + by);

      return scrolls;
    },
    [distance, release, sideways] as const,
  );

const settled = async (page: Page, count: number) => {
  await expect(reads(page)).toHaveText(String(count));
  await expect(ring(page)).toHaveCount(0);
};

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 740 }, isMobile: true, hasTouch: true });

  test('a touch pull from the top fills the ring, spins it while the queries refetch, and only then', async ({
    page,
    openFixture,
  }) => {
    const main = page.locator('#main-content');

    await openFixture(new URL('./PullRefresh.fixture.tsx', import.meta.url));
    await settled(page, 1);

    expect(await drag(main, PULL_REFRESH.trigger / 2, 'touchmove')).toBe(false);
    await expect(ring(page)).toHaveAttribute('data-progress');
    await main.dispatchEvent('touchcancel');
    await settled(page, 1);

    expect(await drag(main, PULL_REFRESH.trigger / 2)).toBe(false);
    await settled(page, 1);

    expect(await drag(page.locator('#inner'), PULL_REFRESH.trigger + 40)).toBe(true);
    await settled(page, 1);

    expect(await drag(main, PULL_REFRESH.trigger, 'touchend', PULL_REFRESH.trigger + 40)).toBe(
      true,
    );
    await settled(page, 1);

    await main.evaluate((view) => {
      view.scrollTop = 200;
    });
    expect(await drag(main, PULL_REFRESH.trigger + 40)).toBe(true);
    await settled(page, 1);

    await main.evaluate((view) => {
      view.scrollTop = 0;
    });
    await drag(main, PULL_REFRESH.trigger + 40);
    await expect(ring(page)).toBeVisible();
    await expect(ring(page)).not.toHaveAttribute('data-progress');
    await expect(page.getByRole('status')).toHaveText('Refreshing');
    await settled(page, 2);
  });
});

test.describe('on a desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('a pull does nothing', async ({ page, openFixture }) => {
    await openFixture(new URL('./PullRefresh.fixture.tsx', import.meta.url));
    await settled(page, 1);

    expect(await drag(page.locator('#main-content'), PULL_REFRESH.trigger + 40)).toBe(true);
    await settled(page, 1);
  });
});
