import { expect, test } from 'bun:test';

import { imageType, localImagePath } from './local-images';

test('a Markdown image on this machine resolves to its file, and anything else stays remote', () => {
  expect(localImagePath('/Users/me/captures/front%20door.jpg')).toBe(
    '/Users/me/captures/front door.jpg',
  );
  expect(localImagePath('file:///tmp/radar.PNG')).toBe('/tmp/radar.PNG');
  expect(localImagePath('https://radar.test/now.png')).toBeUndefined();
  expect(localImagePath('//cdn.test/now.png')).toBeUndefined();
  expect(localImagePath('/Users/me/.ssh/id_ed25519')).toBeUndefined();
  expect(imageType('/a/b.webp')).toBe('image/webp');
});
