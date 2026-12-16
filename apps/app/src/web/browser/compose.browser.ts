import type { Page } from '@playwright/test';
import { CHAT_IMAGE_SIDE } from '@visor/shared/images/attachments';
import { expect, test } from '@visor/testing/browser/browser.fixture';

const pixels = (page: Page, name: string) =>
  page
    .getByRole('img', { name })
    .evaluate((image: HTMLImageElement) =>
      image.decode().then(() => ({ width: image.naturalWidth, height: image.naturalHeight })),
    );

test('a picked screenshot comes back no larger than chat images', async ({ page, openFixture }) => {
  await openFixture(new URL('./compose.fixture.tsx', import.meta.url));

  expect(await pixels(page, 'Large pick')).toEqual({
    width: CHAT_IMAGE_SIDE,
    height: CHAT_IMAGE_SIDE / 2,
  });
  expect(await pixels(page, 'Small pick')).toEqual({ width: 600, height: 400 });
});
