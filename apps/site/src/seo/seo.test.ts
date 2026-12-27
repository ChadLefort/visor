import { expect, test } from 'bun:test';

import { SITE_ORIGIN } from '@visor/shared/site';

import { articleLd, ldJson, softwareLd } from './seo';

test('describes a docs page as an article about Visor, with its own address', () => {
  const article = articleLd({ title: 'Install on macOS', pathname: '/docs/install/macos/' });

  expect(article).toMatchObject({
    '@type': 'TechArticle',
    headline: 'Install on macOS',
    url: `${SITE_ORIGIN}/docs/install/macos/`,
    about: { '@id': softwareLd('').url + '/#visor' },
  });
  expect('description' in article).toBe(false);
  expect(articleLd({ title: 'A', description: 'B', pathname: '/docs/' }).description).toBe('B');
});

test("keeps a title's angle bracket from closing the script tag", () => {
  const json = ldJson([{ headline: '</script><b>' }]);

  expect(json).not.toContain('<');
  expect(JSON.parse(json)).toEqual([{ headline: '</script><b>' }]);
});
