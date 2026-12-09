import { expect, test } from 'bun:test';

import { imageType, localImagePath } from './local-images';
import cases from './local-images.fixtures.json';

test('a Markdown image on this machine resolves to its file, and anything else stays remote', () => {
  for (const { name, src, path } of cases) {
    expect(localImagePath(src), name).toBe(path ?? undefined);
  }
});

test('a picture takes the type its extension names', () => {
  expect(imageType('/a/b.webp')).toBe('image/webp');
});
