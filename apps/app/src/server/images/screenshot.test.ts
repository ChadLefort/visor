import { expect, test } from 'bun:test';

import { MAX_IMAGE_LENGTH } from '@visor/shared/images/attachments';

import { noisyPng } from './png.fixture';
import { sizedScreenshot } from './screenshot';

test('a screenshot no PNG under the limit can hold comes back as a JPEG that fits', async () => {
  const png = noisyPng(900);

  expect(png.length).toBeGreaterThan(MAX_IMAGE_LENGTH);

  const { result, size } = await sizedScreenshot(png, 'Chrome');
  const [image] = result.output ?? [];

  expect(image).toMatchObject({ type: 'image', mimeType: 'image/jpeg' });
  expect(image?.type === 'image' && image.data.length).toBeLessThanOrEqual(MAX_IMAGE_LENGTH);
  expect(size).toBeDefined();
});

test('a picture from a sharp display is shown at the size the page has', async () => {
  const { result, size } = await sizedScreenshot(noisyPng(64), 'Chrome', {
    width: 32,
    height: 32,
  });

  const [image] = result.output ?? [];

  expect(size).toEqual({ width: 32, height: 32 });
  expect(
    image?.type === 'image' && (await new Bun.Image(Buffer.from(image.data, 'base64')).metadata()),
  ).toMatchObject({ width: 32, height: 32 });
});
