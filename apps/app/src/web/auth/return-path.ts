import { FRAME_PAGE_PATH } from '@visor/shared/frame';

// A scheme like `https:` or `javascript:` at the start, which a path never has.
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Where to go after signing in, from the page's `?return=`: only the frame's own page on this
 * origin, like `/frame/`, so the parameter can never send anyone elsewhere. Anything else is
 * ignored.
 */
export const frameReturnPath = (search: string, origin: string) => {
  const value = new URLSearchParams(search).get('return');

  if (
    !value?.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\') ||
    SCHEME.test(value)
  )
    return undefined;

  try {
    const url = new URL(value, origin);

    return url.origin === origin && url.pathname.startsWith(FRAME_PAGE_PATH)
      ? `${url.pathname}${url.search}${url.hash}`
      : undefined;
  } catch {
    // A value that doesn't parse as a URL goes nowhere.
    return undefined;
  }
};
