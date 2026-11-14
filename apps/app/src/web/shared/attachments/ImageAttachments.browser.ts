import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

// What the clipboard holds: its image's type and size, read back as the page would paste it.
const clipboardImage = (page: Page) =>
  page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const type = item?.types.find((each) => each.startsWith('image/'));

    if (!item || !type) return undefined;

    const bitmap = await createImageBitmap(await item.getType(type));

    return { type, width: bitmap.width, height: bitmap.height };
  });

for (const [index, kind] of [
  [1, 'PNG'],
  [2, 'JPEG'],
] as const) {
  test(`copies a ${kind} from its full-size preview to the clipboard as a PNG`, async ({
    page,
    openFixture,
  }) => {
    await openFixture(new URL('./ImageAttachments.fixture.tsx', import.meta.url));
    await page.getByRole('button', { name: `Open image ${index} full size` }).click();

    const dialog = page.getByRole('dialog', { name: `Image #${index}` });

    await dialog.getByRole('button', { name: 'Copy image' }).click();
    await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await clipboardImage(page)).toEqual({ type: 'image/png', width: 40, height: 30 });
  });
}
