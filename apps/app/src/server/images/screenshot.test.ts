import { expect, test } from 'bun:test';
import { crc32, deflateSync } from 'node:zlib';

import { sizedScreenshot } from './screenshot';

const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  const sum = Buffer.alloc(4);

  length.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));

  return Buffer.concat([length, body, sum]);
};

// Noise, which no PNG shrinks well, as a busy page's screenshot doesn't.
const noisyPng = (size: number) => {
  const header = Buffer.alloc(13);
  let seed = 7;

  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);

  const rows = Buffer.alloc(size * (size * 3 + 1));

  for (let index = 0; index < rows.length; index += 1) {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    rows[index] = index % (size * 3 + 1) === 0 ? 0 : seed >>> 24;
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
};

test('a screenshot no PNG under the limit can hold comes back as a JPEG that fits', async () => {
  const png = noisyPng(64);
  const limit = Math.floor(png.length / 2);
  const { result, size } = await sizedScreenshot(png, 'Chrome', limit);
  const [image] = result.output ?? [];

  expect(image).toMatchObject({ type: 'image', mimeType: 'image/jpeg' });
  expect(image?.type === 'image' && image.data.length).toBeLessThanOrEqual(limit);
  expect(size).toBeDefined();
});
