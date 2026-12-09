import { isAppPage } from '@visor/shared/navigation/app-page';

// oxlint-disable-next-line visor/comments -- offline page runs without the app's modules
/**
 * The offline page's copy of the app's `resumePage`, since it runs without the app's modules: it
 * carries `isAppPage` as its source text. It may refuse more than `resumePage`, never less, which
 * its test holds it to.
 */
export const safePage = String.raw`value => {
    const isAppPage = ${isAppPage};
    try {
      if (typeof value !== 'string' || !isAppPage(value)) return '/';
      const url = new URL(value, location.origin);
      if (url.origin !== location.origin || !/^\/[\w/-]*$/.test(url.pathname) || /^\/(api|auth)(\/|$)/.test(url.pathname)) return '/';
      return url.pathname + url.search;
    } catch { return '/'; }
  }`;
