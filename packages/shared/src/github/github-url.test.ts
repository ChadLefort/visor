import { expect, test } from 'bun:test';

import { ItemLinksSchema } from '../chats/chats';
import { PULL_REQUEST_IN_TEXT, PULL_REQUEST_PREFIX, PULL_REQUEST_URL } from './github';

test('linked pull requests require an exact github.com URL', () => {
  const url = 'https://github.com/an-owner/a.repo/pull/012';

  expect(ItemLinksSchema.parse({ pullRequest: url }).pullRequest).toEqual({ url, number: 12 });

  for (const value of [
    url + '/',
    url + '?q=x',
    url + '#discussion',
    'see ' + url,
    url.replace('https:', 'http:'),
  ]) {
    expect(ItemLinksSchema.safeParse({ pullRequest: value }).success).toBe(false);
  }
});

test('text discovery and prefix navigation keep their existing matching boundaries', () => {
  const url = 'https://github.com/an-owner/a.repo/pull/12';

  expect(PULL_REQUEST_URL.exec(url)?.slice(1)).toEqual(['an-owner', 'a.repo', '12']);
  expect(PULL_REQUEST_IN_TEXT.exec(`See ${url}#discussion`)?.[0]).toBe(url);
  expect(PULL_REQUEST_PREFIX.exec(`${url}/files`)?.[3]).toBe('12');
  expect(PULL_REQUEST_PREFIX.test(`See ${url}`)).toBe(false);
});
