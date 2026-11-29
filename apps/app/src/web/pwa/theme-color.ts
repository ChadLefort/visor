import { ONE_DARK } from '@visor/shared/appearance/themes';
import { PHONE_QUERY } from '@visor/ui/breakpoints';

/**
 * A phone's browser tab, which shows no launch image. Safari tints its own bars from the page, by
 * theme-color, its background and what's fixed at its edges, so the page starts in the colour the
 * app shows there: its header's, and the page's under Safari's floating toolbar, the theme's
 * sidebar. loading.css keeps the loader in it there too.
 */
export const PHONE_TAB = `${PHONE_QUERY} and (display-mode: browser)`;

/** That colour before the stylesheets arrive: the cached theme's, or the default theme's. */
export const edgeBackground = `var(--sidebar-solid, ${ONE_DARK.sidebar})`;

/** The default theme's, until the page reads the theme it draws in. */
export const themeColorMeta = { name: 'theme-color', content: ONE_DARK.sidebar };

/**
 * Sets theme-color to `color`, or to the theme the page draws in now. Reading that forces a style
 * recalculation, so a caller that knows the colour passes it. Refers to nothing outside itself, so
 * the head runs it too.
 */
export const followThemeColor = (
  color = getComputedStyle(document.documentElement).getPropertyValue('--sidebar-solid').trim(),
) => {
  if (color) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
};

/** Run in the head once the cached theme is in, so theme-color follows it from the start. */
export const themeColorScript = `(${followThemeColor})();`;
