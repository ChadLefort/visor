import { expect, test } from 'bun:test';

import { SITE_ORIGIN } from '@visor/shared/site';

import { articleLd, canonical, ldJson, SHARE_IMAGE, softwareLd, websiteLd } from './seo';

test("a page's canonical address is on the site, whatever host served it", () => {
  expect(canonical('/')).toBe(`${SITE_ORIGIN}/`);
  expect(canonical('/docs/install/macos/')).toBe(`${SITE_ORIGIN}/docs/install/macos/`);
});

test('describes Visor as free software for macOS and Linux, by its author', () => {
  const software = softwareLd('Runs on your machine.');

  expect(software).toMatchObject({
    '@type': 'SoftwareApplication',
    name: 'Visor',
    description: 'Runs on your machine.',
    url: SITE_ORIGIN,
    image: SHARE_IMAGE.url,
    operatingSystem: 'macOS, Linux',
    offers: { price: '0' },
  });
  expect(software.author).toEqual(websiteLd().author);
});

test('describes a docs page as an article about Visor, with its own address', () => {
  const article = articleLd({ title: 'Install on macOS', pathname: '/docs/install/macos/' });

  expect(article).toMatchObject({
    '@type': 'TechArticle',
    headline: 'Install on macOS',
    url: `${SITE_ORIGIN}/docs/install/macos/`,
    about: { '@id': softwareLd('').url + '/#visor' },
  });
  // A page with no description says nothing rather than an empty one.
  expect('description' in article).toBe(false);
  expect(articleLd({ title: 'A', description: 'B', pathname: '/docs/' }).description).toBe('B');
});

test("keeps a title's angle bracket from closing the script tag", () => {
  const json = ldJson([{ headline: '</script><b>' }]);

  expect(json).not.toContain('<');
  expect(JSON.parse(json)).toEqual([{ headline: '</script><b>' }]);
});
