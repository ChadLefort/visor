import { expect, test } from '@visor/testing/browser/browser.fixture';

test('a click beside the page lands while the page fades in', async ({ page, openFixture }) => {
  await openFixture(new URL('./motion.fixture.tsx', import.meta.url));
  await page.evaluate(() => document.documentElement.style.setProperty('--motion', '30s'));
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.locator('#main-content')).toHaveText('Page 2');

  const count = await page.getByRole('button', { name: 'Count' }).boundingBox();

  if (!count) throw new Error('The Count button has no box.');

  await page.mouse.click(count.x + count.width / 2, count.y + count.height / 2);
  await expect(page.locator('output')).toHaveText('1');
  expect(await page.evaluate(() => Boolean(document.activeViewTransition))).toBe(true);
});
