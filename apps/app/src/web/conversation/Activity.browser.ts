import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

// Animations, computed colors and reduced motion need a real browser; Activity.test.tsx covers the
// states.

const selectScenario = (page: Page, scenario: string) =>
  page
    .getByRole('navigation', { name: 'Activity scenarios' })
    .getByRole('button', { name: scenario, exact: true })
    .click();

/** Saves the page to ACTIVITY_SCREENSHOT_DIR when that's set, to check the look by eye. */
const capture = async (page: Page, name: string) => {
  const directory = process.env.ACTIVITY_SCREENSHOT_DIR;

  if (directory) await page.screenshot({ path: `${directory}/${name}.png` });
};

const checkTextOnlyMotion = async (page: Page) => {
  expect(
    await page.evaluate(() => {
      const heading = document.querySelector('.working-label')?.closest('.message-heading');
      const label = heading?.querySelector('.working-label');

      if (!heading || !label) return false;

      const letters = [...label.querySelectorAll('.working-shimmer > span')];

      const fixed = [
        heading.querySelector('strong'),
        heading.querySelector(':scope > span[aria-hidden="true"]'),
      ];

      const rects = () =>
        [label, ...fixed].map((element) => {
          const { x, y, width, height } = element?.getBoundingClientRect() ?? new DOMRect();

          return [x, y, width, height];
        });

      const sample = (time: number) => {
        for (const element of letters)
          for (const animation of element.getAnimations()) {
            animation.pause();
            animation.currentTime = time;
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

// The color a CSS value computes to, as an element's computed color reads.
const computedColor = (page: Page, value: string) =>
  page.evaluate((color) => {
    const swatch = document.body.appendChild(document.createElement('span'));

    swatch.style.color = color;

    const computed = getComputedStyle(swatch).color;

    swatch.remove();

    return computed;
  }, value);

const runningIcons = (page: Page) => page.locator('.sidebar .ticket-status-icon svg');

const checkRunningIcons = async (page: Page) => {
  const green = await computedColor(page, 'var(--teal)');

  await expect(runningIcons(page)).toHaveCount(2);
  expect(
    await runningIcons(page).evaluateAll(
      (icons, color) =>
        icons.every(
          (icon) =>
            icon.matches('.spin[role="img"]') &&
            icon.getAnimations().length === 1 &&
            !!icon.parentElement &&
            getComputedStyle(icon.parentElement).color === color,
        ),
      green,
    ),
  ).toBe(true);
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
      const icons = [...document.querySelectorAll('.sidebar .ticket-status-icon svg')];

      return (
        !!label &&
        !!shimmer &&
        label.firstChild?.textContent === 'thinking' &&
        getComputedStyle(label).color !== 'transparent' &&
        getComputedStyle(shimmer).display === 'none' &&
        label.getAnimations({ subtree: true }).length === 0 &&
        icons.every(
          (icon) =>
            icon.getAnimations().length === 0 && getComputedStyle(icon).transform === 'none',
        ) &&
        document.documentElement.scrollWidth <= innerWidth
      );
    }),
  ).toBe(true);
  await capture(page, 'activity-reduced-mobile');
  await selectScenario(page, 'waiting-model');
  await expect
    .poll(() =>
      page.evaluate(() => document.querySelector('.working-label')?.firstChild?.textContent),
    )
    .toBe('waiting for the model');
  expect(
    await page
      .locator('.working-label')
      .evaluate((label) => label.getAnimations({ subtree: true }).length),
  ).toBe(0);
};

test('animates only live model status text and running conversation icons, with static reduced motion', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./Activity.fixture.tsx', import.meta.url));
  await expect(page.locator('.working-label')).toBeAttached();
  await checkTextOnlyMotion(page);
  await checkRunningIcons(page);
  await capture(page, 'activity-thinking-desktop');
  await selectScenario(page, 'waiting-model');
  await expect(page.locator('.working-shimmer')).toBeAttached();
  await capture(page, 'activity-waiting-model-desktop');
  await selectScenario(page, 'completed');
  await expect(page.locator('.sidebar .spin')).toHaveCount(0);
  await capture(page, 'activity-completed-desktop');
  await checkReducedMotion(page);
});
