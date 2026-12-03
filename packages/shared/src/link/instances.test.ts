import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { InstanceSchema } from './instances';

test('an instance reads with its name and address', () => {
  const url = 'https://studio.example.com';

  expect(z.safeParse(InstanceSchema, { name: 'Studio', url }).success).toBe(true);
  expect(z.safeParse(InstanceSchema, { name: 'Studio', url: 'not an address' }).success).toBe(
    false,
  );
});
