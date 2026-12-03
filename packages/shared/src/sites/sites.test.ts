import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import rules from './site-rules.fixtures.json';
import { isVisorPage, siteId, SitesSchema } from './sites';
import fixture from './sites.fixtures.json';

// The iPhone app decodes the same answer in SitesTests.swift.
test('the shared sites answer decodes', () => {
  expect(z.safeParse(SitesSchema, fixture).success).toBe(true);
});

test('an address to open is a web URL, never a path or another scheme', () => {
  const [site] = fixture.sites;

  for (const address of ['/api/sites/shop', 'javascript:alert(1)']) {
    expect(z.safeParse(SitesSchema, { ...fixture, sites: [{ ...site, address }] }).success).toBe(
      false,
    );
  }
});

// The iPhone app reads the same cases in SitesTests.swift, to know a site it opened by its address.
test.each(rules.ids)('$address is the site $id', ({ address, id }) => {
  expect(siteId(address)).toBe(id);
});

test.each(rules.visorPages)('"$title" at $address is another Visor: $visor', (page) => {
  expect(isVisorPage(page.title, page.address)).toBe(page.visor);
});
