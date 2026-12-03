import type { Locator } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';

test.use({ viewport: { width: 390, height: 900 }, isMobile: true, hasTouch: true });

const tap = async (button: Locator) => {
  const box = await button.boundingBox();

  if (!box) throw new Error('The button has no box.');

  await button.page().touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
};

test('a tap while disabled leaves the next tap, once enabled, working', async ({
  page,
  openFixture,
}) => {
  // So the tap can run out React Aria's 80 ms click fallback while the button's still disabled.
  await page.clock.install();
  await openFixture(new URL('./Button.fixture.tsx', import.meta.url));

  const save = page.getByRole('button', { name: 'Save' });

  await expect(save).toBeDisabled();
  await tap(save);
  await page.clock.runFor(100);
  await page.getByRole('button', { name: 'Toggle' }).click();
  await expect(save).toBeEnabled();

  await tap(save);
  await page.clock.runFor(100);
  await expect(page.locator('#presses')).toHaveText('1');
});
