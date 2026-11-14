import { hasFields, persistedStore, storedStateScript } from '../state/persisted';

/** The theme last drawn on this device: its CSS, and the syntax theme and scheme for code. */
type CachedTheme = { css?: string; syntax?: string; scheme?: string };

const isText = (value: unknown) => typeof value === 'string';

const THEME_CACHE = 'visor:themes:cache';

// Temporary carry-over (round 4): the cache's key before it was a store, read by the head script
// and copied into the store below until this device draws a theme again. Remove once every device
// has.
const EARLIER_THEME_CACHE = 'visor:theme';

/**
 * The theme last drawn on this device, so the next page load paints in it, code included, before
 * the dashboard says which theme is chosen. The head script reads it before any module loads.
 */
export const themeCache = persistedStore<CachedTheme>({
  key: THEME_CACHE,
  defaults: {},
  accept: (value): value is CachedTheme =>
    hasFields<CachedTheme>(value, { css: isText, syntax: isText, scheme: isText }),
});

// Temporary carry-over (round 4), with EARLIER_THEME_CACHE: the old cache's theme, syntax and
// scheme go into the store before code highlighting reads it, as the head script paints its CSS.
const carryOver = () => {
  try {
    if (themeCache.getState().css !== undefined) return;

    const earlier: unknown = JSON.parse(localStorage.getItem(EARLIER_THEME_CACHE) ?? 'null');

    if (
      hasFields<CachedTheme>(earlier, { css: isText, syntax: isText, scheme: isText }) &&
      typeof earlier.css === 'string'
    )
      themeCache.setState(earlier);
  } catch {
    // No storage, as on the server or in a private window: nothing to carry.
  }
};

carryOver();

declare global {
  interface Window {
    __visorThemeSheet?: CSSStyleSheet;
  }
}

/**
 * Runs in the page's head before it paints: the cached theme as an adopted stylesheet, which React
 * never sees, so hydration finds the page as the server sent it. The router runs head scripts again
 * on some navigations, so a page that already has its theme sheet keeps it.
 */
export const themeScript = `try {
  const cached = ${storedStateScript(THEME_CACHE)} ?? JSON.parse(localStorage.getItem(${JSON.stringify(EARLIER_THEME_CACHE)}) || 'null');
  if (!window.__visorThemeSheet && cached && typeof cached.css === 'string') {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(cached.css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    window.__visorThemeSheet = sheet;
  }
} catch {}`;

export const themeSheet = () => {
  if (window.__visorThemeSheet) return window.__visorThemeSheet;

  const created = new CSSStyleSheet();

  document.adoptedStyleSheets = [...document.adoptedStyleSheets, created];
  window.__visorThemeSheet = created;

  return created;
};
