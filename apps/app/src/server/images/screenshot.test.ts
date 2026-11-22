import { expect, test } from 'bun:test';

import { noisyPng } from './noisy-png.fixture';
import { sizedScreenshot } from './screenshot';

test('a screenshot no PNG under the limit can hold comes back as a JPEG that fits', async () => {
  const png = noisyPng(64);
  const limit = Math.floor(png.length / 2);
  const { result, size } = await sizedScreenshot(png, 'Chrome', limit);
  const [image] = result.output ?? [];

  expect(image).toMatchObject({ type: 'image', mimeType: 'image/jpeg' });
  expect(image?.type === 'image' && image.data.length).toBeLessThanOrEqual(limit);
  expect(size).toBeDefined();
});
