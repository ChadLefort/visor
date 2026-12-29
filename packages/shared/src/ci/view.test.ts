import { expect, it } from 'bun:test';

import * as z from 'zod/mini';

import { ExternalLinkSchema } from './external-links';
import { ticketExternalLinksSchema } from './view';

const available = (url: string) => ({ state: 'available' as const, url });
const unavailable = { state: 'unavailable' as const, reason: 'No pull request yet.' };

it('refuses links that carry a login, a query or an encoded path', () => {
  for (const url of [
    'http://github.com/example/fixture/pull/42',
    'https://user:secret@github.com/example/fixture/pull/42',
    'https://@github.com/example/fixture/pull/42',
    'https://github.com/example/fixture/pull/42?',
    'https://github.com/example/fixture/pull/42#',
    'https://github.com/example/fixture/foo/%2e%2e/pull/42',
    'javascript:alert(1)',
  ]) {
    expect(z.validate(ExternalLinkSchema, available(url))).toBe(false);
  }
});

it("accepts repository links before publication and refuses another repository's", () => {
  const links = {
    ticketId: 'PROJ-1',
    identity: null,
    jira: available('https://jira.example.test/browse/PROJ-1'),
    github: unavailable,
    repository: available('https://github.com/example/fixture'),
  };

  expect(z.validate(ticketExternalLinksSchema('PROJ-1'), links)).toBe(true);
  expect(
    z.validate(ticketExternalLinksSchema('PROJ-1'), { ...links, repository: unavailable }),
  ).toBe(true);
  expect(z.validate(ticketExternalLinksSchema('PROJ-2'), links)).toBe(false);
  expect(
    z.validate(ticketExternalLinksSchema('PROJ-1'), {
      ...links,
      jira: available('https://jira.example.test/browse/PROJ-2'),
    }),
  ).toBe(false);
  expect(
    z.validate(ticketExternalLinksSchema('PROJ-1'), {
      ...links,
      github: available('https://github.com/other/repo/pull/42'),
    }),
  ).toBe(false);
  expect(
    z.validate(ticketExternalLinksSchema('PROJ-1'), {
      ...links,
      github: available('https://github.com/example/fixture/pull/42'),
    }),
  ).toBe(true);

  for (const url of [
    'http://github.com/example/fixture',
    'https://github.com.evil.test/example/fixture',
    'https://user:secret@github.com/example/fixture',
    'https://github.com/example/fixture?',
    'https://github.com/example/fixture#',
    'https://github.com/example/%66ixture',
    'https://github.com/example/fixture/../other',
    'https://github.com/example/fixture/',
    'https://github.com/example/fixture/pull/42',
    'https://github.com/example',
    'https://github.com/-example/fixture',
  ]) {
    expect(
      z.validate(ticketExternalLinksSchema('PROJ-1'), { ...links, repository: available(url) }),
    ).toBe(false);
  }
});
