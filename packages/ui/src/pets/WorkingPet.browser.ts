import { expect, test } from '@visor/testing/browser/browser.fixture';

test('a working pet loads its frames and overhangs its row rather than making it taller', async ({
  page,
  openFixture,
}) => {
  const frames = page.locator('.working-pet img');

  await openFixture(new URL('./WorkingPet.fixture.tsx', import.meta.url));
  await expect(frames).toHaveCount(5);
  await expect
    .poll(() =>
      frames.evaluateAll((images) =>
        images.every(
          (image) =>
            image instanceof HTMLImageElement && image.complete && image.naturalWidth === 88,
        ),
      ),
    )
    .toBe(true);

  expect(
    await page
      .locator('[data-row="chat-1"] .working-pet img')
      .evaluate((image) => image.getBoundingClientRect().width),
  ).toBe(22);
  expect(
    await page
      .locator('[data-row]')
      .evaluateAll((rows) => new Set(rows.map((row) => row.getBoundingClientRect().height)).size),
  ).toBe(1);
});
