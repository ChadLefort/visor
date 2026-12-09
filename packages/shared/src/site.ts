/** Visor's public site, which serves the docs, the push relay and the phone's sign-in callback. */
export const SITE_ORIGIN = 'https://visor.chadlefort.com';

export const GITHUB = 'https://github.com/ChadLefort/visor';

export const docsUrl = (path: string) => `${SITE_ORIGIN}/docs/${path}`;
