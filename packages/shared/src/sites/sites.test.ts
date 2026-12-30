import { expect, test } from 'bun:test';

import rules from './site-rules.fixtures.json';
import { isVisorPage, siteId } from './sites';
import type { SiteList } from './sites';
import fixture from './sites.fixtures.json';

// oxlint-disable-next-line visor/comments -- the iPhone app decodes this same fixture in SitesTests.swift, so it has to stay what the server sends
fixture satisfies SiteList;

test.each(rules.ids)('$address is the site $id', ({ address, id }) => {
  expect(siteId(address)).toBe(id);
});

test.each(rules.visorPages)('"$title" at $address is another Visor: $visor', (page) => {
  expect(isVisorPage(page.title, page.address)).toBe(page.visor);
});
