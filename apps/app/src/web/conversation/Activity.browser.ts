import type { Page } from '@playwright/test';
import { expect, keepScreen, test } from '@visor/testing/browser/browser.fixture';

const selectScenario = (page: Page, scenario: string) =>
  page
    .getByRole('navigation', { name: 'Activity scenarios' })
    .getByRole('button', { name: scenario, exact: true })
    .click();

const checkTextOnlyMotion = async (page: Page) => {
  expect(
    await page.evaluate(() => {
      const heading = document.querySelector('.working-label')?.closest('.message-heading');
      const label = heading?.querySelector('.working-label');

      if (!heading || !label) {
        return false;
      }

      const letters = [...label.querySelectorAll('.working-shimmer > span')];

      const fixed = [
        heading.querySelector('strong'),
        heading.querySelector(':scope > span[aria-hidden="true"]:not(.loading-ring)'),
      ];

      const rects = () =>
        [label, ...fixed].map((element) => {
          const { x, y, width, height } = element?.getBoundingClientRect() ?? new DOMRect();

          return [x, y, width, height];
        });

      const sample = (time: number) => {
        for (const element of letters) {
          for (const animation of element.getAnimations()) {
            animation.pause();
            animation.currentTime = time;
          }
        }

        return letters.map((element) => Number(getComputedStyle(element).opacity));
      };

      const before = rects();
      const early = sample(500);
      const late = sample(900);

      return (
        letters.length === 8 &&
        (early[0] ?? 0) > (late[0] ?? 0) &&
        (early.at(-1) ?? 0) < (late.at(-1) ?? 0) &&
        JSON.stringify(before) === JSON.stringify(rects()) &&
        fixed.every((element) => element?.getAnimations().length === 0) &&
        label.querySelector('.working-shimmer')?.getAttribute('aria-hidden') === 'true'
      );
    }),
  ).toBe(true);
};

const computedColor = (page: Page, value: string) =>
  page.evaluate((color) => {
    const swatch = document.createElement('span');

    document.body.append(swatch);
    swatch.style.color = color;

    const computed = getComputedStyle(swatch).color;

    swatch.remove();

    return computed;
  }, value);

const runningIcons = (page: Page) => page.locator('.sidebar .ticket-status-icon .loading-ring');

const checkRunningIcons = async (page: Page) => {
  const green = await computedColor(page, 'var(--teal)');

  await expect(runningIcons(page)).toHaveCount(2);
  expect(
    await runningIcons(page).evaluateAll(
      (icons, color) =>
        icons.every(
          (icon) =>
            icon.matches('.loading-ring[role="img"]') &&
            icon.getAnimations({ subtree: true }).length === 2 &&
            getComputedStyle(icon).color === color,
        ),
      green,
    ),
  ).toBe(true);
  expect(
    await page
      .locator('.message-heading .loading-ring')
      .evaluate((ring) => getComputedStyle(ring).color),
  ).toBe(green);
};

const checkOneClock = async (page: Page) => {
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.querySelectorAll('.loading-ring, .stop-button')]
          .flatMap((ring) => ring.getAnimations({ subtree: true }))
          .map(({ startTime, effect }) => [startTime, effect?.getTiming().duration].join(' '))
          .filter((time, at, times) => times.indexOf(time) === at),
      ),
    )
    .toEqual(['0 2000']);
};

const checkReducedMotion = async (page: Page) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 1000 });
  await selectScenario(page, 'thinking');
  await expect(page.locator('.working-label')).toBeAttached();
  await expect(runningIcons(page)).toHaveCount(2);
  expect(
    await page.evaluate(() => {
      const label = document.querySelector('.working-label');
      const shimmer = label?.querySelector('.working-shimmer');
      const icons = [...document.querySelectorAll('.sidebar .ticket-status-icon .loading-ring')];

      return {
        stillText:
          !!label &&
          !!shimmer &&
          label.firstChild?.textContent === 'thinking' &&
          getComputedStyle(label).color !== 'transparent' &&
          getComputedStyle(shimmer).display === 'none' &&
          label.getAnimations({ subtree: true }).length === 0,
        rings: icons.map((icon) =>
          icon
            .getAnimations({ subtree: true })
            .map((animation) => (animation instanceof CSSAnimation ? animation.animationName : ''))
            .join(),
        ),
        fits: document.documentElement.scrollWidth <= innerWidth,
      };
    }),
  ).toEqual({
    stillText: true,
    rings: ['loading-ring-pulse', 'loading-ring-pulse'],
    fits: true,
  });
  await keepScreen(page, 'activity-reduced-mobile');
};

test('animates only live model status text and running conversation icons, with still text and pulsing rings under reduced motion', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./Activity.fixture.tsx', import.meta.url));
  await expect(page.locator('.working-label')).toBeAttached();
  await checkTextOnlyMotion(page);
  await checkRunningIcons(page);
  await checkOneClock(page);
  await keepScreen(page, 'activity-thinking-desktop');
  await selectScenario(page, 'completed');
  await expect(page.locator('.sidebar .loading-ring')).toHaveCount(0);
  await keepScreen(page, 'activity-completed-desktop');
  await checkReducedMotion(page);
});
