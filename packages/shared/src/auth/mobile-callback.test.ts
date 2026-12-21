import { expect, test } from 'bun:test';

import { MobileLoopbackCallbackSchema } from './mobile-callback';
import cases from './mobile-callback.fixtures.json';

test('accepts only canonical loopback HTTP callbacks on the SSO callback path', () => {
  for (const item of cases.callbacks) {
    expect(MobileLoopbackCallbackSchema.safeParse(item.url).success, item.name).toBe(item.valid);
  }
});
