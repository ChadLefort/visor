import { ONE_DARK } from '@visor/shared/appearance/themes';
import { PHONE_QUERY } from '@visor/ui/responsive/breakpoints';

/**
 * A phone's browser tab, which shows no launch image. Safari tints its own bars from the page, by
 * theme-color, its background and what's fixed at its edges, so the page starts in the colour the
 * app shows there: its header's, and the page's under Safari's floating toolbar, the theme's
 * sidebar. loading.css keeps the loader in it there too.
 */
export const PHONE_TAB = `${PHONE_QUERY} and (display-mode: browser)`;

export const edgeBackground = `var(--sidebar-solid, ${ONE_DARK.sidebar})`;

export const themeColorMeta = { name: 'theme-color', content: ONE_DARK.sidebar };

export const followThemeColor = (color: string) => {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
};

// oxlint-disable-next-line visor/comments -- the Mac app's precompiled backend keeps no function's source, so toString() gives [native code]
// Text, for the head: the colour the page draws in now, before any module loads.
export const themeColorScript = `{
  const color = getComputedStyle(document.documentElement).getPropertyValue('--sidebar-solid').trim();
  if (color) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
}`;
