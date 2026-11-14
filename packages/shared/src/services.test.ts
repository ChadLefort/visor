import { expect, test } from 'bun:test';

import { ManagedPhoneSchema } from './managed-protocol';
import { PhoneInputSchema } from './types';

test('service ids retain lowercase grammar and 128 character bound', () => {
  for (const service of ['web-api', 'a_1', 'a'.repeat(128)]) {
    expect(PhoneInputSchema.safeParse({ service }).success).toBe(true);
    expect(ManagedPhoneSchema.safeParse({ service, port: 45000, urls: [] }).success).toBe(true);
  }

  for (const service of ['', 'Web', '-api', 'a/b', 'a'.repeat(129)]) {
    expect(PhoneInputSchema.safeParse({ service }).success).toBe(false);
    expect(ManagedPhoneSchema.safeParse({ service, port: 45000, urls: [] }).success).toBe(false);
  }
});
