import type { Page } from '@playwright/test';
import { moveTouches } from '@visor/testing/browser/browser-touch.fixture';
import { expect, test } from '@visor/testing/browser/browser.fixture';

// Stays in a browser: it checks layout against the phone's visual viewport, touch scrolling and
// native focus.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const customAnswer = (page: Page) => page.locator('.question-custom input');

const open = async (page: Page, openFixture: (entry: URL) => Promise<void>) => {
  await openFixture(new URL('./QuestionPrompt.fixture.tsx', import.meta.url));
  await expect(customAnswer(page)).toBeEnabled();
};

// iOS reduces only the visual viewport as the keyboard opens, leaving the layout viewport unchanged.
const openKeyboard = (page: Page) =>
  page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 360 });
    window.visualViewport?.dispatchEvent(new Event('resize'));

    return new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  });

const readLayout = (page: Page) =>
  page.evaluate(() => {
    const input = document.querySelector('.question-custom input');
    const scroller = document.querySelector('.question-prompt');

    if (!(input instanceof HTMLInputElement) || !scroller) throw new Error('No question prompt.');

    const field = input.getBoundingClientRect();
    const box = scroller.getBoundingClientRect();

    return {
      value: input.value,
      overflow: getComputedStyle(scroller).overflowY,
      fieldTop: field.top,
      fieldBottom: field.bottom,
      scrollTop: scroller.scrollTop,
      top: box.top,
      bottom: box.bottom,
      viewport: window.visualViewport?.height,
      layoutViewport: window.innerHeight,
    };
  });

const scrollTop = (page: Page) => page.locator('.question-prompt').evaluate((box) => box.scrollTop);

test('keeps an empty custom answer visible as the keyboard opens and allows scrolling the question', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await customAnswer(page).focus();
  await openKeyboard(page);

  const layout = await readLayout(page);

  await expect(customAnswer(page)).toBeFocused();
  expect(layout.value).toBe('');
  expect(layout.layoutViewport).toBe(844);
  expect(layout.viewport).toBe(360);
  expect(layout.overflow).toBe('auto');
  expect(layout.fieldTop).toBeGreaterThanOrEqual(layout.top);
  expect(layout.fieldBottom).toBeLessThanOrEqual(layout.bottom);
  expect(layout.bottom).toBeLessThanOrEqual(layout.viewport ?? 0);
  expect(layout.scrollTop).toBeGreaterThan(0);
  await moveTouches(page, [
    { from: { x: 190, y: layout.top + 30 }, to: { x: 190, y: layout.top + 210 } },
  ]);
  await expect.poll(() => scrollTop(page)).toBeLessThan(layout.scrollTop);
  await expect(customAnswer(page)).toBeFocused();

  const latest = page.getByRole('button', { name: 'Jump to latest' });
  const navigation = await latest.boundingBox();

  expect(navigation?.y).toBeGreaterThanOrEqual(0);
  expect((navigation?.y ?? 0) + (navigation?.height ?? 0)).toBeLessThanOrEqual(layout.top);
  // A click lands only where nothing covers the button.
  await latest.click();
  await expect(page.getByText('Jumped to latest')).toBeVisible();
});

test('a long command shows four lines until opened, then scrolls inside its block', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./QuestionPermission.fixture.tsx', import.meta.url));

  const command = page.getByLabel('Command to run');
  const toggle = page.getByRole('button', { name: 'Show full command' });
  const height = () => command.evaluate((block) => block.clientHeight);

  await expect(page.getByRole('option')).toHaveText(['1Allow', '2Decline']);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  const collapsed = await height();

  await toggle.click();
  await expect(page.getByRole('button', { name: 'Show less' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  expect(await height()).toBeGreaterThan(collapsed * 2);
  expect(await command.evaluate((block) => block.scrollHeight > block.clientHeight)).toBe(true);
  expect(await command.evaluate((block) => getComputedStyle(block).overflowY)).toBe('auto');
});

test('does not move focus to an unanswered field when the available space changes', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await page.getByRole('option').first().focus();
  await openKeyboard(page);
  await expect(page.getByRole('option').first()).toBeFocused();
  expect(
    await page.evaluate(() => {
      const input = document.querySelector('.question-custom input');
      const scroller = document.querySelector('.question-prompt');

      return (
        !!input &&
        !!scroller &&
        input.getBoundingClientRect().bottom > scroller.getBoundingClientRect().bottom
      );
    }),
  ).toBe(true);
});
