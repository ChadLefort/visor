import { expect, test } from 'bun:test';

import { githubImageUrl } from './github-images';

const attachment =
  'https://github.com/user-attachments/assets/12345678-1234-1234-1234-123456789abc';

test('recognizes current and legacy GitHub attachments and its signed image proxy', () => {
  for (const source of [
    attachment,
    attachment.replace('/user-attachments/assets/', '/example/site/assets/123/'),
    'https://user-images.githubusercontent.com/123/456-screen-shot.png',
    'https://private-user-images.githubusercontent.com/123/456-screen.jpg?jwt=fixture-signature',
    `https://camo.githubusercontent.com/${'a'.repeat(40)}/123abc`,
  ]) {
    expect(githubImageUrl(source)).toBe(source);
  }

  expect(githubImageUrl(`${attachment}#image`)).toBe(attachment);
});

test('rejects non-attachment addresses, credentials, misleading hosts and unsafe schemes', () => {
  for (const source of [
    '',
    '//user-images.githubusercontent.com/123/456.png',
    '/tmp/private.png',
    'file:///tmp/private.png',
    'data:image/png;base64,abc',
    'javascript:alert(1)',
    'https://constructor/path.png',
    'https://__proto__/path.png',
    attachment.replace('https:', 'http:'),
    attachment.replace('github.com', 'github.com.evil.test'),
    attachment.replace('github.com', 'github.com@evil.test'),
    attachment.replace('github.com', 'owner:secret@github.com'),
    attachment.replace('github.com', 'github.com:8443'),
    attachment.replace('github.com', '127.0.0.1'),
    attachment.replace('/assets/', '/assets/../'),
    `${attachment}/extra`,
    'https://github.com/owner/repo/blob/main/image.png',
    'https://user-images.githubusercontent.com/123/payload.svg',
    'https://private-user-images.githubusercontent.com/123/%2fsecret.png',
    'https://avatars.githubusercontent.com/u/1',
    `https://github.com\\@evil.test/user-attachments/assets/${'a'.repeat(36)}`,
    ` ${attachment}`,
    `${attachment}?${'a'.repeat(8192)}`,
  ]) {
    expect(githubImageUrl(source)).toBeUndefined();
  }
});
