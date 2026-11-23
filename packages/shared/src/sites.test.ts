import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { SitesSchema } from './sites';
import fixture from './sites.fixtures.json';

// The iPhone app decodes the same answer in SitesTests.swift.
test('the shared sites answer decodes', () => {
  expect(z.safeParse(SitesSchema, fixture).success).toBe(true);
});

test('an address to open is a web URL, never a path or another scheme', () => {
  const [site] = fixture.sites;

  for (const address of ['/api/sites/shop', 'javascript:alert(1)'])
    expect(z.safeParse(SitesSchema, { ...fixture, sites: [{ ...site, address }] }).success).toBe(
      false,
    );
});
