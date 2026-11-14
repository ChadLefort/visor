import { expect, test } from 'bun:test';

import { requestOrigin } from './request-policy';

const own = 'http://127.0.0.1:3141';

const request = (headers: Record<string, string>) =>
  new Request(own, { method: 'POST', headers: new Headers(headers) });

test('Chromium’s Origin: null counts as ours only when the browser says it’s same-origin', () => {
  expect(requestOrigin(request({ Origin: 'null', 'Sec-Fetch-Site': 'same-origin' }), own)).toBe(
    own,
  );
  expect(requestOrigin(request({ Origin: 'null', 'Sec-Fetch-Site': 'cross-site' }), own)).toBe(
    'null',
  );
  expect(requestOrigin(request({ Origin: 'null' }), own)).toBe('null');
  expect(requestOrigin(request({ Origin: 'https://evil.test' }), own)).toBe('https://evil.test');
  expect(requestOrigin(request({}), own)).toBeNull();
});
