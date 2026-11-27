import { expect, test } from 'bun:test';

import { unreachableReason } from './peer-call';

test("a call that reached nothing says why in the system's words, or that it timed out", () => {
  const refused = Object.assign(
    new TypeError('EHOSTUNREACH: Was there a typo in the url or port?'),
    {
      code: 'EHOSTUNREACH',
    },
  );

  expect(unreachableReason(refused)).toBe('EHOSTUNREACH');
  expect(unreachableReason(new DOMException('The operation timed out.', 'TimeoutError'))).toBe(
    'timed out',
  );
  expect(unreachableReason(new Error('fetch failed'))).toBe('fetch failed');
});
