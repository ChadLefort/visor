import { expect, it } from 'bun:test';

import * as z from 'zod/mini';

import { parseRequest } from '../responses';
import { MemoryReviewInputSchema } from './memory';

const review = { enabled: true, time: '03:00', timeZone: 'UTC' };

it('runs a review on at least one day, with every day left out', () => {
  expect(z.safeParse(MemoryReviewInputSchema, { ...review, days: [1, 3] }).success).toBe(true);
  expect(z.safeParse(MemoryReviewInputSchema, review).success).toBe(true);
  expect(
    z.safeParse(MemoryReviewInputSchema, { ...review, days: [] }).error?.issues[0]?.message,
  ).toBe('Choose at least one day.');
});

it('says why an empty day list is refused even where the route names the whole request', () => {
  expect(() =>
    parseRequest(MemoryReviewInputSchema, { ...review, days: [] }, 'Provide the review settings.'),
  ).toThrow('Choose at least one day.');
});
