import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { SitesSchema } from './sites';
import fixture from './sites.fixtures.json';

// The iPhone app decodes the same answer in SitesTests.swift.
test('the shared sites answer decodes, with each way a site opens', () => {
  const { sites } = z.parse(SitesSchema, fixture);

  expect(new Set(sites.map(({ open }) => open.kind))).toEqual(new Set(['direct', 'proxied']));
  expect(sites.some(({ running }) => !running)).toBe(true);
});

test('a site that opens through Visor needs a path on its origin', () => {
  const site = { ...fixture.sites[1], open: { kind: 'proxied', path: 'http://localhost:5173/' } };

  expect(z.safeParse(SitesSchema, { sites: [site] }).success).toBe(false);
});
