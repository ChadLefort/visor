import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { InstanceSchema } from './instances';

test('an instance reads with its name and address', () => {
  const url = 'https://cake.example.com';

  expect(z.safeParse(InstanceSchema, { name: 'Cake', url }).success).toBe(true);
  expect(z.safeParse(InstanceSchema, { name: 'Cake', url: 'not an address' }).success).toBe(false);
});
