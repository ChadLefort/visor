import { expect, test } from 'bun:test';

import { ItemLinksSchema } from '../chats/chats';
import { parsePullPrefix, parsePullUrl, PULL_REQUEST_IN_TEXT } from './github';

test('linked pull requests require an exact github.com URL', () => {
  const url = 'https://github.com/an-owner/a.repo/pull/012';

  expect(ItemLinksSchema.parse({ pullRequests: [url] }).pullRequests).toEqual([
    { url, number: 12 },
  ]);

  for (const value of [
    url + '/',
    url + '?q=x',
    url + '#discussion',
    'see ' + url,
    url.replace('https:', 'http:'),
  ]) {
    expect(ItemLinksSchema.safeParse({ pullRequests: [value] }).success).toBe(false);
  }
});

test('text discovery and prefix navigation keep their existing matching boundaries', () => {
  const url = 'https://github.com/an-owner/a.repo/pull/12';

  const parts = { owner: 'an-owner', repo: 'a.repo', number: '12' };

  expect(parsePullUrl(url)).toEqual(parts);
  expect(parsePullUrl(`${url}/files`)).toBeUndefined();
  expect(PULL_REQUEST_IN_TEXT.exec(`See ${url}#discussion`)?.[0]).toBe(url);
  expect(parsePullPrefix(`${url}/files`)).toEqual(parts);
  expect(parsePullPrefix(`See ${url}`)).toBeUndefined();
});
