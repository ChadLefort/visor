import { expect, test } from 'bun:test';

import links from './pair-links.fixtures.json';
import { pairLink } from './sharing';

test.each(links)('a pairing link: $name', ({ link, url }) => {
  expect(pairLink(link)).toBe(url);
});
