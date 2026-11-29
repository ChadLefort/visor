import { docsUrl, SITE_ORIGIN } from '@visor/shared/site';

import { GITHUB, LATEST_RELEASE, TOUR } from '../links';

export const TITLE = 'Visor: your local development agent';

/** The picture a link preview shows, drawn by `@visor/brand`. */
export const SHARE_IMAGE = {
  url: `${SITE_ORIGIN}/share-card.png`,
  type: 'image/png',
  width: 1200,
  height: 630,
  alt: 'Visor, your local development agent, beside the stages an item moves through',
} as const;

export const ROBOTS = 'index, follow, max-image-preview:large';

export const canonical = (pathname: string) => new URL(pathname, SITE_ORIGIN).toString();

// The same person the owner's own site describes, so search engines join the two.
const AUTHOR = {
  '@type': 'Person',
  '@id': 'https://chadlefort.com#chad-lefort',
  name: 'Chad Lefort',
  url: 'https://chadlefort.com',
} as const;

const APP = `${SITE_ORIGIN}/#visor`;

export const softwareLd = (description: string) => ({
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  '@id': APP,
  name: 'Visor',
  description,
  url: SITE_ORIGIN,
  image: SHARE_IMAGE.url,
  applicationCategory: 'DeveloperApplication',
  operatingSystem: 'macOS, Linux',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  license: `${GITHUB}/blob/main/LICENSE`,
  downloadUrl: LATEST_RELEASE,
  softwareHelp: docsUrl(''),
  author: AUTHOR,
  sameAs: [GITHUB, TOUR],
});

export const websiteLd = () => ({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'Visor',
  url: SITE_ORIGIN,
  inLanguage: 'en',
  author: AUTHOR,
});

export const articleLd = (page: { title: string; description?: string; pathname: string }) => ({
  '@context': 'https://schema.org',
  '@type': 'TechArticle',
  headline: page.title,
  ...(page.description ? { description: page.description } : {}),
  url: canonical(page.pathname),
  image: SHARE_IMAGE.url,
  inLanguage: 'en',
  isPartOf: { '@type': 'WebSite', name: 'Visor docs', url: docsUrl('') },
  about: { '@id': APP },
  author: AUTHOR,
});

/** JSON for a script tag: a `<` in a title can't close the tag early. */
export const ldJson = (data: readonly object[]) => JSON.stringify(data).replaceAll('<', '\\u003c');
